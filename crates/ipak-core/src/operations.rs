//! Fixed-argument manager operations. Only one mutation runs at a time.
use crate::authorization::{Authorization, CredentialStore, OsCredentialStore, Session};
use crate::{kinds, resolve, InstallPlan};
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    path::PathBuf,
    process::Stdio,
    sync::{Arc, Mutex},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::{mpsc, watch},
    time::{timeout, Duration},
};
use zeroize::{Zeroize, Zeroizing};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Install,
    Remove,
    Update,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub manager: String,
    pub package: String,
    pub action: Action,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Log {
    pub sequence: u64,
    pub stream: String,
    pub text: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    pub id: u64,
    pub request: Request,
    pub status: String,
    pub logs: VecDeque<Log>,
    pub dropped_logs: u64,
    pub exit_code: Option<i32>,
    pub message: String,
}
#[derive(Default)]
struct State {
    next: u64,
    current: Option<Operation>,
    cancel: Option<watch::Sender<bool>>,
    sequence: u64,
}
#[derive(Clone)]
pub struct Engine(Arc<Mutex<State>>, Arc<dyn CredentialStore>);
impl Default for Engine {
    fn default() -> Self {
        Self(
            Arc::new(Mutex::new(State::default())),
            Arc::new(OsCredentialStore::default()),
        )
    }
}
const LOG_LIMIT: usize = 1200;

pub fn plan(request: &Request) -> Result<InstallPlan, String> {
    // Validate independently of any caller-provided executable/arguments.
    crate::validate_package(&request.package)?;
    let p = request.package.as_str();
    let (executable, args, elevation): (&str, Vec<&str>, bool) =
        match (request.manager.as_str(), request.action) {
            ("homebrew", a) => (
                "brew",
                vec![
                    match a {
                        Action::Install => "install",
                        Action::Remove => "uninstall",
                        Action::Update => "upgrade",
                    },
                    "--formula",
                    "--",
                    p,
                ],
                false,
            ),
            ("macports", a) => (
                "port",
                vec![
                    "-N",
                    match a {
                        Action::Install => "install",
                        Action::Remove => "uninstall",
                        Action::Update => "upgrade",
                    },
                    p,
                ],
                true,
            ),
            ("apt", Action::Install) => (
                "apt-get",
                vec!["-y", "--no-remove", "install", "--", p],
                true,
            ),
            ("apt", Action::Remove) => ("apt-get", vec!["-y", "remove", "--", p], true),
            ("apt", Action::Update) => (
                "apt-get",
                vec!["-y", "--no-remove", "install", "--only-upgrade", "--", p],
                true,
            ),
            ("winget", a) => (
                "winget.exe",
                vec![
                    match a {
                        Action::Install => "install",
                        Action::Remove => "uninstall",
                        Action::Update => "upgrade",
                    },
                    "--id",
                    p,
                    "--exact",
                    "--disable-interactivity",
                ],
                false,
            ),
            _ => return Err("Unsupported manager".into()),
        };
    Ok(InstallPlan {
        manager: request.manager.clone(),
        executable: executable.into(),
        args: args.into_iter().map(String::from).collect(),
        requires_elevation: elevation,
        executable_enabled: true,
    })
}
fn command(request: &Request) -> Result<(PathBuf, Vec<String>), String> {
    if !kinds(std::env::consts::OS)
        .iter()
        .any(|k| k.id() == request.manager)
    {
        return Err("Manager is not supported on this operating system".into());
    }
    let plan = plan(request)?;
    let executable = resolve(&plan.executable).ok_or("Package manager executable was not found")?;
    if plan.requires_elevation {
        let sudo = PathBuf::from("/usr/bin/sudo");
        if !sudo.is_file() {
            return Err("Administrator authorization requires /usr/bin/sudo".into());
        }
        let helper = std::env::current_exe()
            .map_err(|_| "Could not locate the native authorization helper")?;
        let action = match request.action {
            Action::Install => "install",
            Action::Remove => "remove",
            Action::Update => "update",
        };
        let args = vec![
            "-S".into(),
            "-k".into(),
            "-p".into(),
            String::new(),
            "--".into(),
            helper.to_string_lossy().into_owned(),
            "--ipak-privileged-operation".into(),
            request.manager.clone(),
            action.into(),
            request.package.clone(),
        ];
        Ok((sudo, args))
    } else {
        Ok((executable, plan.args))
    }
}
impl Engine {
    pub fn snapshot(&self) -> Option<Operation> {
        self.0.lock().unwrap().current.clone()
    }
    pub fn start(&self, request: Request) -> Result<u64, String> {
        self.start_authorized(request, None)
    }
    pub fn start_authorized(
        &self,
        request: Request,
        authorization: Option<Authorization>,
    ) -> Result<u64, String> {
        let elevated = plan(&request)?.requires_elevation;
        if elevated != authorization.is_some() {
            return Err(if elevated {
                "Administrator authorization is required."
            } else {
                "This manager does not accept administrator credentials."
            }
            .into());
        }
        let (executable, args) = command(&request)?;
        self.launch_authorized(request, executable, args, authorization)
    }
    #[cfg(test)]
    fn launch(
        &self,
        request: Request,
        executable: PathBuf,
        args: Vec<String>,
    ) -> Result<u64, String> {
        self.launch_authorized(request, executable, args, None)
    }
    fn launch_authorized(
        &self,
        request: Request,
        executable: PathBuf,
        args: Vec<String>,
        authorization: Option<Authorization>,
    ) -> Result<u64, String> {
        let mut state = self.0.lock().unwrap();
        if state.cancel.is_some() {
            return Err("Another operation is still running".into());
        }
        state.next += 1;
        let id = state.next;
        let (tx, rx) = watch::channel(false);
        state.cancel = Some(tx);
        state.current = Some(Operation {
            id,
            request,
            status: "running".into(),
            logs: VecDeque::new(),
            dropped_logs: 0,
            exit_code: None,
            message: "Running package manager…".into(),
        });
        drop(state);
        let engine = self.clone();
        tokio::spawn(async move {
            engine.run(executable, args, rx, authorization).await;
        });
        Ok(id)
    }
    pub fn cancel(&self, id: u64) -> Result<(), String> {
        let mut state = self.0.lock().unwrap();
        if state.current.as_ref().map(|o| o.id) != Some(id) {
            return Err("Operation no longer exists".into());
        }
        let tx = state
            .cancel
            .as_ref()
            .ok_or("Operation has already finished")?;
        tx.send(true)
            .map_err(|_| "Operation has already finished")?;
        if let Some(op) = state.current.as_mut() {
            op.status = "cancelling".into();
            op.message =
                "Stopping the process tree… Changes already made are not rolled back.".into();
        }
        Ok(())
    }
    pub fn shutdown(&self) {
        let state = self.0.lock().unwrap();
        if let Some(tx) = &state.cancel {
            let _ = tx.send(true);
        }
    }
    fn log(&self, stream: &str, text: String) {
        let mut state = self.0.lock().unwrap();
        state.sequence += 1;
        let sequence = state.sequence;
        if let Some(op) = state.current.as_mut() {
            if op.logs.len() == LOG_LIMIT {
                op.logs.pop_front();
                op.dropped_logs += 1;
            }
            op.logs.push_back(Log {
                sequence,
                stream: stream.into(),
                text,
            });
        }
    }
    fn finish(&self, status: &str, code: Option<i32>, message: String) {
        let mut state = self.0.lock().unwrap();
        if let Some(op) = state.current.as_mut() {
            op.status = status.into();
            op.exit_code = code;
            op.message = message;
        }
        state.cancel = None;
    }
    async fn run(
        &self,
        executable: PathBuf,
        args: Vec<String>,
        mut cancel: watch::Receiver<bool>,
        authorization: Option<Authorization>,
    ) {
        let mut session: Option<Session> = if let Some(auth) = authorization {
            let store = self.1.clone();
            let lookup =
                tokio::task::spawn_blocking(move || crate::authorization::resolve(auth, &*store));
            let resolved = tokio::select! {
                biased;
                _ = cancel.changed() => { self.finish("cancelled", None, "Authorization cancelled. No package manager was started.".into()); return; }
                result = timeout(Duration::from_secs(60), lookup) => result,
            };
            match resolved {
                Ok(Ok(Ok(s))) => Some(s),
                Ok(Ok(Err(e))) => {
                    self.finish("failed", None, e);
                    return;
                }
                _ => {
                    self.finish("failed", None, "Credential store did not respond. Unlock your keychain or enter the password without saving.".into());
                    return;
                }
            }
        } else {
            None
        };
        let redaction = session
            .as_ref()
            .map(|s| Arc::new(Zeroizing::new(s.password.as_bytes().to_vec())));

        let mut cmd = Command::new(&executable);
        cmd.args(&args)
            .stdin(if session.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .env("NO_COLOR", "1")
            .env("TERM", "dumb")
            .env("LC_ALL", "C")
            .env("HOMEBREW_NO_AUTO_UPDATE", "1")
            .env("HOMEBREW_NO_INSTALL_CLEANUP", "1")
            .env("DEBIAN_FRONTEND", "noninteractive");
        #[cfg(unix)]
        cmd.process_group(0);
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                self.finish("failed", None, format!("Could not start manager: {e}"));
                return;
            }
        };
        let pid = child.id();
        if let Some(ref session) = session {
            let mut input = child.stdin.take().unwrap();
            let write = async {
                input.write_all(session.password.as_bytes()).await?;
                input.write_all(b"\n").await?;
                input.shutdown().await
            };
            let sent = tokio::select! {
                biased;
                _ = cancel.changed() => { stop_tree(pid, true).await; let _ = child.kill().await; self.finish("cancelled", None, "Authorization cancelled.".into()); return; }
                result = timeout(Duration::from_secs(5), write) => result,
            };
            if !matches!(sent, Ok(Ok(()))) {
                stop_tree(pid, true).await;
                let _ = child.kill().await;
                self.finish("failed", None, "Could not send credentials to sudo.".into());
                return;
            }
        }

        let (tx, mut rx) = mpsc::channel(32);
        let out = tokio::spawn(read_stream(
            child.stdout.take().unwrap(),
            "stdout",
            tx.clone(),
            redaction.clone(),
        ));
        let err = tokio::spawn(read_stream(
            child.stderr.take().unwrap(),
            "stderr",
            tx.clone(),
            redaction.clone(),
        ));
        drop(tx);
        let mut cancelled = false;
        let result = loop {
            tokio::select! {
                biased;
                status = child.wait() => break status,
                _ = cancel.changed(), if !cancelled => {
                    cancelled = true;
                    stop_tree(pid, false).await;
                    let result = timeout(Duration::from_secs(4), child.wait()).await;
                    break match result { Ok(s) => s, Err(_) => { stop_tree(pid, true).await; let _ = child.start_kill(); child.wait().await } };
                }
                Some((stream, text)) = rx.recv() => self.log(stream, text),
            }
        };
        if cancelled {
            stop_tree(pid, true).await;
        }
        // A manager may leave descendants holding a pipe open. Do not hang the UI forever.
        let drain = async {
            while let Some((stream, text)) = rx.recv().await {
                self.log(stream, text);
            }
        };
        if timeout(Duration::from_secs(2), drain).await.is_err() {
            stop_tree(pid, true).await;
        }
        out.abort();
        err.abort();
        let mut success_message = "Package manager completed successfully.".to_string();
        if !cancelled && result.as_ref().is_ok_and(|s| s.success()) {
            if let Some(session) = session.take().filter(|s| s.remember) {
                let store = self.1.clone();
                let saved =
                    tokio::task::spawn_blocking(move || store.save(&session.password)).await;
                success_message = match saved { Ok(Ok(())) => "Package manager completed successfully. Password saved in the OS keychain.".into(), Ok(Err(e)) => e, Err(_) => "Operation succeeded, but credential storage failed; password was not saved.".into() };
            }
        }
        match result {
            _ if cancelled => self.finish("cancelled", None, "Stopped. Partial changes may remain; inventory is being refreshed. Interrupted system transactions may require manager repair.".into()),
            Ok(s) if s.success() => self.finish("succeeded", s.code(), success_message),
            Ok(s) => self.finish("failed", s.code(), format!("Manager exited with {}. Review the log. For authorization errors, retry with your current login password. WinGet agreements must be reviewed in WinGet first.", s.code().map_or("a signal".into(), |v| v.to_string()))),
            Err(e) => self.finish("failed", None, e.to_string()),
        }
    }
}
async fn read_stream(
    mut reader: impl tokio::io::AsyncRead + Unpin,
    stream: &'static str,
    tx: mpsc::Sender<(&'static str, String)>,
    secret: Option<Arc<Zeroizing<Vec<u8>>>>,
) {
    let mut buffer = [0; 4096];
    let mut redactor = Redactor {
        pending: Vec::new(),
        secret,
    };
    loop {
        match reader.read(&mut buffer).await {
            Ok(0) | Err(_) => {
                let bytes = redactor.push(&[], true);
                if !bytes.is_empty() {
                    let _ = tx
                        .send((stream, String::from_utf8_lossy(&bytes).into_owned()))
                        .await;
                }
                break;
            }
            Ok(n) => {
                let bytes = redactor.push(&buffer[..n], false);
                let text: String = String::from_utf8_lossy(&bytes)
                    .chars()
                    .filter(|c| !c.is_control() || matches!(c, '\n' | '\t' | '\r'))
                    .collect();
                if tx.send((stream, text)).await.is_err() {
                    break;
                }
            }
        }
    }
}
struct Redactor {
    pending: Vec<u8>,
    secret: Option<Arc<Zeroizing<Vec<u8>>>>,
}
impl Drop for Redactor {
    fn drop(&mut self) {
        self.pending.zeroize();
    }
}
impl Redactor {
    fn push(&mut self, bytes: &[u8], eof: bool) -> Vec<u8> {
        let Some(secret) = self.secret.as_ref().filter(|s| !s.is_empty()) else {
            return bytes.to_vec();
        };
        self.pending.extend_from_slice(bytes);
        let mut output = Vec::new();
        let mut index = 0;
        while self.pending.len() - index >= secret.len() {
            if self.pending[index..].starts_with(secret) {
                output.extend_from_slice(b"[redacted]");
                index += secret.len();
            } else {
                output.push(self.pending[index]);
                index += 1;
            }
        }
        self.pending.drain(..index);
        if eof {
            if !self.pending.is_empty() && secret.starts_with(&self.pending) {
                output.extend_from_slice(b"[redacted]");
            } else {
                output.extend_from_slice(&self.pending);
            }
            self.pending.clear();
        }
        output
    }
}
async fn stop_tree(pid: Option<u32>, force: bool) {
    let Some(pid) = pid else {
        return;
    };
    #[cfg(unix)]
    unsafe {
        libc::kill(
            -(pid as i32),
            if force { libc::SIGKILL } else { libc::SIGTERM },
        );
    }
    #[cfg(windows)]
    {
        let _ = force;
        let _ = Command::new("taskkill.exe")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output()
            .await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request() -> Request {
        Request {
            manager: "homebrew".into(),
            package: "jq".into(),
            action: Action::Install,
        }
    }
    async fn completed(e: &Engine) -> Operation {
        timeout(Duration::from_secs(10), async {
            loop {
                let s = e.snapshot().unwrap();
                if !["running", "cancelling"].contains(&s.status.as_str()) {
                    return s;
                }
                tokio::time::sleep(Duration::from_millis(15)).await;
            }
        })
        .await
        .unwrap()
    }
    #[test]
    fn fixed_plans_and_validation() {
        for manager in ["homebrew", "macports", "apt", "winget"] {
            for action in [Action::Install, Action::Remove, Action::Update] {
                let r = Request {
                    manager: manager.into(),
                    action,
                    ..request()
                };
                assert!(plan(&r).unwrap().args.contains(&"jq".into()));
            }
        }
        for package in ["--all", "a;whoami", "a\nb", "a/../b"] {
            assert!(plan(&Request {
                package: package.into(),
                ..request()
            })
            .is_err());
        }
        assert!(plan(&Request {
            manager: "shell".into(),
            ..request()
        })
        .is_err());
        assert!(plan(&Request {
            manager: "apt".into(),
            action: Action::Update,
            ..request()
        })
        .unwrap()
        .args
        .contains(&"--only-upgrade".into()));
    }
    #[tokio::test]
    async fn streams_output_and_reports_failure() {
        let e = Engine::default();
        #[cfg(unix)]
        let (binary, args) = (
            "/bin/sh",
            vec!["-c", "printf 'first\\n'; printf 'problem\\n' >&2; exit 7"],
        );
        #[cfg(windows)]
        let (binary, args) = (
            "C:\\Windows\\System32\\cmd.exe",
            vec!["/C", "echo first & echo problem 1>&2 & exit /b 7"],
        );
        e.launch(
            request(),
            binary.into(),
            args.into_iter().map(String::from).collect(),
        )
        .unwrap();
        let op = completed(&e).await;
        assert_eq!(op.status, "failed");
        assert_eq!(op.exit_code, Some(7));
        assert!(op
            .logs
            .iter()
            .any(|l| l.stream == "stdout" && l.text.contains("first")));
        assert!(op
            .logs
            .iter()
            .any(|l| l.stream == "stderr" && l.text.contains("problem")));
    }
    #[tokio::test]
    async fn success_and_spawn_failure() {
        let e = Engine::default();
        #[cfg(unix)]
        let (binary, args) = ("/bin/sh", vec!["-c", "exit 0"]);
        #[cfg(windows)]
        let (binary, args) = ("C:\\Windows\\System32\\cmd.exe", vec!["/C", "exit /b 0"]);
        e.launch(
            request(),
            binary.into(),
            args.into_iter().map(String::from).collect(),
        )
        .unwrap();
        assert_eq!(completed(&e).await.status, "succeeded");
        e.launch(request(), PathBuf::from("/nonexistent-ipak-test"), vec![])
            .unwrap();
        assert_eq!(completed(&e).await.status, "failed");
    }
    #[tokio::test]
    async fn cancellation_and_exclusion() {
        let e = Engine::default();
        #[cfg(unix)]
        let (binary, args) = ("/bin/sh", vec!["-c", "echo started; sleep 30 & wait"]);
        #[cfg(windows)]
        let (binary, args) = (
            "C:\\Windows\\System32\\cmd.exe",
            vec!["/C", "echo started & ping -n 30 127.0.0.1 >nul"],
        );
        let id = e
            .launch(
                request(),
                binary.into(),
                args.into_iter().map(String::from).collect(),
            )
            .unwrap();
        assert!(e.launch(request(), binary.into(), vec![]).is_err());
        timeout(Duration::from_secs(5), async {
            while e.snapshot().unwrap().logs.is_empty() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        assert!(e.cancel(id + 1).is_err());
        e.cancel(id).unwrap();
        assert_eq!(completed(&e).await.status, "cancelled");
        assert!(e.cancel(id).is_err());
    }
    #[test]
    fn logs_are_bounded() {
        let e = Engine::default();
        e.0.lock().unwrap().current = Some(Operation {
            id: 1,
            request: request(),
            status: "running".into(),
            logs: VecDeque::new(),
            dropped_logs: 0,
            exit_code: None,
            message: String::new(),
        });
        for _ in 0..1500 {
            e.log("stdout", "x".into());
        }
        let op = e.snapshot().unwrap();
        assert_eq!(op.logs.len(), LOG_LIMIT);
        assert_eq!(op.dropped_logs, 300);
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn plans_drive_install_update_remove_lifecycle() {
        let dir = std::env::temp_dir().join(format!("ipak-lifecycle-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fixture = dir.join("manager.sh");
        std::fs::write(
            &fixture,
            r#"case "$1" in
install) printf installed > "$0.state" ;;
upgrade) printf updated > "$0.state" ;;
uninstall) rm "$0.state" ;;
*) exit 4 ;;
esac
printf '%s %s\n' "$1" "$4"
"#,
        )
        .unwrap();
        let e = Engine::default();
        for (action, expected) in [
            (Action::Install, Some("installed")),
            (Action::Update, Some("updated")),
            (Action::Remove, None),
        ] {
            let request = Request {
                action,
                ..request()
            };
            let mut args = vec![fixture.to_string_lossy().into_owned()];
            args.extend(plan(&request).unwrap().args);
            e.launch(request, "/bin/sh".into(), args).unwrap();
            let op = completed(&e).await;
            assert_eq!(op.status, "succeeded");
            assert!(op.logs.iter().any(|l| l.text.contains("jq")));
            let content = std::fs::read_to_string(dir.join("manager.sh.state")).ok();
            assert_eq!(content.as_deref(), expected);
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn cancellation_stops_descendant_changes() {
        let marker =
            std::env::temp_dir().join(format!("ipak-cancel-marker-{}", std::process::id()));
        let _ = std::fs::remove_file(&marker);
        let e = Engine::default();
        let script = "(sleep 1; echo unexpected > \"$1\") & echo started; wait";
        let id = e
            .launch(
                request(),
                "/bin/sh".into(),
                vec![
                    "-c".into(),
                    script.into(),
                    "fixture".into(),
                    marker.to_string_lossy().into_owned(),
                ],
            )
            .unwrap();
        timeout(Duration::from_secs(3), async {
            while e.snapshot().unwrap().logs.is_empty() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        e.cancel(id).unwrap();
        assert_eq!(completed(&e).await.status, "cancelled");
        tokio::time::sleep(Duration::from_millis(1200)).await;
        assert!(!marker.exists());
    }
    #[test]
    fn redacts_secrets_across_every_chunk_boundary() {
        let secret = Arc::new(Zeroizing::new(b"test-only-password".to_vec()));
        let data = b"before test-only-password after test-only-password";
        for split in 0..=data.len() {
            let mut r = Redactor {
                pending: vec![],
                secret: Some(secret.clone()),
            };
            let mut output = r.push(&data[..split], false);
            output.extend(r.push(&data[split..], false));
            output.extend(r.push(&[], true));
            assert_eq!(
                String::from_utf8(output).unwrap(),
                "before [redacted] after [redacted]"
            );
        }
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn authorization_saves_only_after_success_and_never_in_snapshots() {
        #[derive(Default)]
        struct FakeStore(Mutex<Option<Zeroizing<String>>>);
        impl CredentialStore for FakeStore {
            fn load(&self) -> Result<Zeroizing<String>, String> {
                self.0
                    .lock()
                    .unwrap()
                    .clone()
                    .ok_or("No saved credential".into())
            }
            fn save(&self, secret: &str) -> Result<(), String> {
                *self.0.lock().unwrap() = Some(Zeroizing::new(secret.into()));
                Ok(())
            }
            fn delete(&self) -> Result<(), String> {
                *self.0.lock().unwrap() = None;
                Ok(())
            }
        }
        let store = Arc::new(FakeStore::default());
        let e = Engine(Arc::new(Mutex::new(State::default())), store.clone());
        let auth = || Authorization {
            password: Some("test-only-password".into()),
            use_saved: false,
            remember: true,
            consent_to_store: true,
        };
        for code in [1, 0] {
            let script = format!("IFS= read -r password; printf '%s' \"$password\"; exit {code}");
            e.launch_authorized(
                request(),
                "/bin/sh".into(),
                vec!["-c".into(), script],
                Some(auth()),
            )
            .unwrap();
            let op = completed(&e).await;
            assert_eq!(op.status, if code == 0 { "succeeded" } else { "failed" });
            assert!(!serde_json::to_string(&op)
                .unwrap()
                .contains("test-only-password"));
            assert!(op.logs.iter().any(|l| l.text.contains("[redacted]")));
            assert_eq!(store.0.lock().unwrap().is_some(), code == 0);
        }
        e.launch_authorized(
            request(),
            "/bin/sh".into(),
            vec![
                "-c".into(),
                "IFS= read -r password; test \"$password\" = test-only-password".into(),
            ],
            Some(Authorization {
                password: None,
                use_saved: true,
                remember: false,
                consent_to_store: false,
            }),
        )
        .unwrap();
        assert_eq!(completed(&e).await.status, "succeeded");
        store.delete().unwrap();
        assert!(store.load().is_err());
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn failed_keychain_never_falls_back_to_a_file() {
        struct Unavailable;
        impl CredentialStore for Unavailable {
            fn load(&self) -> Result<Zeroizing<String>, String> {
                Err("Keychain locked".into())
            }
            fn save(&self, _: &str) -> Result<(), String> {
                Err("Password was not saved: keychain locked".into())
            }
            fn delete(&self) -> Result<(), String> {
                Err("Keychain locked".into())
            }
        }
        let e = Engine(
            Arc::new(Mutex::new(State::default())),
            Arc::new(Unavailable),
        );
        e.launch_authorized(
            request(),
            "/nonexistent".into(),
            vec![],
            Some(Authorization {
                password: None,
                use_saved: true,
                remember: false,
                consent_to_store: false,
            }),
        )
        .unwrap();
        assert_eq!(completed(&e).await.message, "Keychain locked");
        e.launch_authorized(
            request(),
            "/bin/sh".into(),
            vec!["-c".into(), "read password; exit 0".into()],
            Some(Authorization {
                password: Some("fixture-secret".into()),
                use_saved: false,
                remember: true,
                consent_to_store: true,
            }),
        )
        .unwrap();
        let op = completed(&e).await;
        assert_eq!(op.status, "succeeded");
        assert!(op.message.contains("not saved"));
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn cancelling_authorization_does_not_save_or_start_a_manager() {
        struct Slow;
        impl CredentialStore for Slow {
            fn load(&self) -> Result<Zeroizing<String>, String> {
                std::thread::sleep(Duration::from_millis(150));
                Ok(Zeroizing::new("fixture".into()))
            }
            fn save(&self, _: &str) -> Result<(), String> {
                panic!("cancelled authorization cannot persist")
            }
            fn delete(&self) -> Result<(), String> {
                Ok(())
            }
        }
        let e = Engine(Arc::new(Mutex::new(State::default())), Arc::new(Slow));
        let id = e
            .launch_authorized(
                request(),
                "/nonexistent".into(),
                vec![],
                Some(Authorization {
                    password: None,
                    use_saved: true,
                    remember: false,
                    consent_to_store: false,
                }),
            )
            .unwrap();
        e.cancel(id).unwrap();
        let op = completed(&e).await;
        assert_eq!(op.status, "cancelled");
        assert!(op.message.contains("No package manager"));
    }
}
