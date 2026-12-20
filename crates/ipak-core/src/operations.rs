//! Fixed-argument manager operations. Only one mutation runs at a time.
use crate::{kinds, resolve, InstallPlan};
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    path::PathBuf,
    process::Stdio,
    sync::{Arc, Mutex},
};
use tokio::{
    io::AsyncReadExt,
    sync::{mpsc, watch},
    time::{timeout, Duration},
};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Install,
    Remove,
    Update,
    ManagerUpdate,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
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
    language: String,
}
#[derive(Default)]
struct AdminControl {
    active: std::sync::atomic::AtomicBool,
    #[cfg(unix)]
    session: tokio::sync::Mutex<Option<crate::admin_session::Session>>,
}
#[derive(Clone, Default)]
pub struct Engine(Arc<Mutex<State>>, Arc<AdminControl>);
const LOG_LIMIT: usize = 1200;

pub fn plan(request: &Request) -> Result<InstallPlan, String> {
    // Validate independently of any caller-provided executable/arguments.
    crate::validate_package(&request.package)?;
    let p = request.package.as_str();
    if request.action == Action::ManagerUpdate {
        let (executable, args, elevation) = match (request.manager.as_str(), p) {
            ("macports", "macports") => ("port", vec!["-N", "selfupdate"], true),
            ("homebrew", "homebrew") => ("brew", vec!["update"], false),
            ("apt", "apt") => (
                "apt-get",
                vec![
                    "-y",
                    "--no-remove",
                    "install",
                    "--only-upgrade",
                    "--",
                    "apt",
                ],
                true,
            ),
            ("winget", "winget") => (
                "winget.exe",
                vec![
                    "upgrade",
                    "--id",
                    "Microsoft.AppInstaller",
                    "--exact",
                    "--source",
                    "winget",
                    "--disable-interactivity",
                ],
                false,
            ),
            _ => return Err("Invalid manager update".into()),
        };
        return Ok(InstallPlan {
            manager: request.manager.clone(),
            executable: executable.into(),
            args: args.into_iter().map(String::from).collect(),
            requires_elevation: elevation,
            executable_enabled: true,
        });
    }
    let (executable, args, elevation): (&str, Vec<&str>, bool) =
        match (request.manager.as_str(), request.action) {
            ("homebrew", a) => (
                "brew",
                vec![
                    match a {
                        Action::Install => "install",
                        Action::Remove => "uninstall",
                        Action::Update => "upgrade",
                        Action::ManagerUpdate => unreachable!(),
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
                        Action::ManagerUpdate => unreachable!(),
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
                        Action::ManagerUpdate => unreachable!(),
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
    Ok((executable, plan.args))
}
impl Engine {
    pub fn set_language(&self, language: &str) {
        self.0.lock().unwrap().language = language.to_owned();
    }
    pub fn language(&self) -> String {
        self.0.lock().unwrap().language.clone()
    }
    pub fn snapshot(&self) -> Option<Operation> {
        self.0.lock().unwrap().current.clone()
    }
    pub fn start(&self, request: Request) -> Result<u64, String> {
        if request.manager == "pip" {
            return crate::pip::start(self, request);
        }
        let (executable, args) = command(&request)?;
        self.launch(request, executable, args)
    }
    pub fn admin_session_active(&self) -> bool {
        self.1.active.load(std::sync::atomic::Ordering::SeqCst)
    }
    pub async fn revoke_admin_session(&self) -> Result<(), String> {
        if self.0.lock().unwrap().cancel.is_some() {
            return Err(
                "Finish or cancel the running operation before ending administrator access.".into(),
            );
        }
        #[cfg(unix)]
        {
            if let Some(session) = self.1.session.lock().await.take() {
                session.close().await;
            }
        }
        self.1
            .active
            .store(false, std::sync::atomic::Ordering::SeqCst);
        Ok(())
    }
    async fn run_elevated(&self, request: Request, mut cancel: watch::Receiver<bool>) {
        #[cfg(unix)]
        {
            let mut current = self.1.session.lock().await;
            if *cancel.borrow() {
                self.finish("cancelled", None, "Cancelled before authorization.".into());
                return;
            }
            if current.is_none() {
                self.log("system","Waiting for the operating system administrator authorization dialog. iPak never receives or stores your password.\n".into());
                match crate::admin_session::Session::authorize(&mut cancel, &self.language()).await
                {
                    Ok(session) => {
                        *current = Some(session);
                        self.1
                            .active
                            .store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                    Err(e) => {
                        self.finish(
                            if e.contains("cancelled") {
                                "cancelled"
                            } else {
                                "failed"
                            },
                            None,
                            e,
                        );
                        return;
                    }
                }
            }
            if *cancel.borrow() {
                self.finish(
                    "cancelled",
                    None,
                    "Cancelled before submitting the package operation.".into(),
                );
                return;
            }
            self.log(
                "system",
                "Using administrator access for this iPak session.\n".into(),
            );
            let result = current
                .as_mut()
                .unwrap()
                .run(request, &mut cancel, |stream, text| self.log(stream, text))
                .await;
            match result {
                Ok(outcome) if outcome.cancelled => self.finish(
                    "cancelled",
                    outcome.code,
                    "Stopped by the privileged helper. Partial package changes may remain.".into(),
                ),
                Ok(outcome) if outcome.code == Some(0) && outcome.error.is_none() => self.finish(
                    "succeeded",
                    outcome.code,
                    "Package manager completed successfully.".into(),
                ),
                Ok(outcome) => self.finish(
                    "failed",
                    outcome.code,
                    outcome
                        .error
                        .unwrap_or_else(|| "Privileged manager failed. Review its output.".into()),
                ),
                Err(error) => {
                    *current = None;
                    self.1
                        .active
                        .store(false, std::sync::atomic::Ordering::SeqCst);
                    self.finish(
                        "failed",
                        None,
                        format!(
                            "{error}. The session ended; inspect package state before retrying."
                        ),
                    );
                }
            }
        }
        #[cfg(not(unix))]
        {
            let _ = (request, &mut cancel);
            self.finish(
                "failed",
                None,
                "This platform uses its package manager's UAC flow.".into(),
            );
        }
    }
    pub(crate) fn launch(
        &self,
        request: Request,
        executable: PathBuf,
        args: Vec<String>,
    ) -> Result<u64, String> {
        self.launch_inner(request, executable, args, None)
    }
    pub(crate) fn launch_project(
        &self,
        request: Request,
        executable: PathBuf,
        args: Vec<String>,
        cwd: PathBuf,
        venv: bool,
    ) -> Result<u64, String> {
        self.launch_inner(request, executable, args, Some((cwd, venv)))
    }
    fn launch_inner(
        &self,
        request: Request,
        executable: PathBuf,
        args: Vec<String>,
        project: Option<(PathBuf, bool)>,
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
            engine.run(executable, args, rx, project).await;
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
        cancel: watch::Receiver<bool>,
        project: Option<(PathBuf, bool)>,
    ) {
        let request = self.snapshot().unwrap().request;
        if plan(&request).is_ok_and(|p| p.requires_elevation) {
            self.run_elevated(request, cancel).await;
            return;
        }
        let mut cancel = cancel;
        let mut cmd = crate::process::command(&executable);
        if request.manager == "pip" {
            for (key, _) in std::env::vars_os() {
                if key.to_string_lossy().starts_with("PIP_")
                    || key.to_string_lossy().starts_with("PYTHON")
                    || key == "VIRTUAL_ENV"
                    || key == "__PYVENV_LAUNCHER__"
                {
                    cmd.env_remove(key);
                }
            }
        }
        cmd.args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .env("NO_COLOR", "1")
            .env("TERM", "dumb")
            .env("LC_ALL", "C")
            .env("HOMEBREW_NO_AUTO_UPDATE", "1")
            .env("HOMEBREW_NO_INSTALL_CLEANUP", "1")
            .env("DEBIAN_FRONTEND", "noninteractive");
        if let Some((cwd, venv)) = project {
            cmd.current_dir(cwd)
                .env_remove("PYTHONPATH")
                .env_remove("PYTHONHOME");
            if venv {
                cmd.env("PIP_REQUIRE_VIRTUALENV", "true");
            }
        }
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
        let (tx, mut rx) = mpsc::channel(32);
        let out = tokio::spawn(read_stream(
            child.stdout.take().unwrap(),
            "stdout",
            tx.clone(),
        ));
        let err = tokio::spawn(read_stream(
            child.stderr.take().unwrap(),
            "stderr",
            tx.clone(),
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
        match result {
            _ if cancelled => self.finish("cancelled", None, "Stopped. Partial changes may remain; inventory is being refreshed. Interrupted system transactions may require manager repair.".into()),
            Ok(s) if s.success() => self.finish("succeeded", s.code(), "Package manager completed successfully.".into()),
            Ok(s) => self.finish("failed", s.code(), format!("Manager exited with {}. Review the log. WinGet agreements must be reviewed in WinGet first.", s.code().map_or("a signal".into(), |v| v.to_string()))),
            Err(e) => self.finish("failed", None, e.to_string()),
        }
    }
}
async fn read_stream(
    mut reader: impl tokio::io::AsyncRead + Unpin,
    stream: &'static str,
    tx: mpsc::Sender<(&'static str, String)>,
) {
    let mut buffer = [0; 4096];
    loop {
        match reader.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let text = String::from_utf8_lossy(&buffer[..n])
                    .chars()
                    .filter(|c| !c.is_control() || matches!(c, '\n' | '\r' | '\t'))
                    .collect();
                if tx.send((stream, text)).await.is_err() {
                    break;
                }
            }
        }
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
        let _ = crate::process::command("taskkill.exe")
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
}

/// Product-facing state intentionally omits terminal output, commands and exit codes.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub message_key: String,
    pub id: u64,
    pub request: Request,
    pub status: String,
    pub phase: String,
    pub message: String,
}
impl Engine {
    pub fn summary(&self) -> Option<Summary> {
        let op = self.snapshot()?;
        let running = ["running", "cancelling"].contains(&op.status.as_str());
        let phase = if !running {
            op.status.clone()
        } else if op.status == "cancelling" {
            "stopping".into()
        } else if plan(&op.request).is_ok_and(|p| p.requires_elevation)
            && !self.admin_session_active()
        {
            "authorizing".into()
        } else {
            op.logs
                .iter()
                .rev()
                .find_map(|l| {
                    let t = l.text.to_lowercase();
                    if t.contains("cleaning") || t.contains("finishing") {
                        Some("finishing")
                    } else if t.contains("downloading")
                        || t.contains("fetching")
                        || t.contains("attempting to fetch")
                        || t.starts_with("get:")
                    {
                        Some("downloading")
                    } else if t.contains("extracting")
                        || t.contains("configuring")
                        || t.contains("building")
                        || t.contains("preparing")
                    {
                        Some("preparing")
                    } else if t.contains("installing")
                        || t.contains("activating")
                        || t.contains("setting up")
                        || t.contains("unpacking")
                    {
                        Some("applying")
                    } else if t.contains("removing") || t.contains("uninstalling") {
                        Some("removing")
                    } else {
                        None
                    }
                })
                .unwrap_or("working")
                .into()
        };
        let (message_key, message): (&str, String) = match op.status.as_str() {
            "succeeded" => (
                "operation.succeeded",
                "Your workspace has been updated.".into(),
            ),
            "cancelled" => (
                "operation.cancelled",
                "Stopped. Some changes may already have been applied.".into(),
            ),
            "failed" => {
                let detail = op.message.to_lowercase();
                let tail = op
                    .logs
                    .iter()
                    .rev()
                    .take(8)
                    .map(|l| l.text.to_lowercase())
                    .collect::<Vec<_>>()
                    .join(" ");
                if tail.contains("externally-managed-environment") {
                    ("operation.pythonManaged", "This Python installation is managed by your operating system. Use Environments or its package manager to change packages.".into())
                } else if tail.contains("permission denied") || tail.contains("not writeable") {
                    ("operation.pythonReadOnly", "This global Python installation is not writable. Use Environments or manage Python through its owner.".into())
                } else if detail.contains("authorization") || detail.contains("polkit") {
                    (
                        "operation.authorization",
                        "Administrator approval was not completed. Please try again.".into(),
                    )
                } else if tail.contains("could not resolve")
                    || tail.contains("failed to connect")
                    || tail.contains("network is unreachable")
                {
                    ("operation.network", "The manager could not connect. Check your internet connection and try again.".into())
                } else if tail.contains("depends on")
                    || tail.contains("dependent")
                    || tail.contains("unmet dependencies")
                {
                    ("operation.dependencies", "Other tools depend on this package. Check its dependencies before trying again.".into())
                } else {
                    ("operation.failed", "The package manager could not finish this change. Your installed list has been refreshed.".into())
                }
            }
            _ => ("operation.working", String::new()),
        };
        Some(Summary {
            message_key: message_key.into(),
            id: op.id,
            request: op.request,
            status: op.status,
            phase,
            message,
        })
    }
}
#[cfg(test)]
mod summary_tests {
    use super::*;
    #[test]
    fn product_state_exposes_phase_without_terminal_details() {
        let engine = Engine::default();
        engine.0.lock().unwrap().current = Some(Operation {
            id: 1,
            request: Request {
                manager: "homebrew".into(),
                package: "jq".into(),
                action: Action::Install,
            },
            status: "running".into(),
            logs: VecDeque::from([Log {
                sequence: 1,
                stream: "stdout".into(),
                text: "Downloading package files; internal-command-details".into(),
            }]),
            dropped_logs: 0,
            exit_code: None,
            message: "internal-command-details".into(),
        });
        let summary = engine.summary().unwrap();
        assert_eq!(summary.phase, "downloading");
        assert_eq!(summary.message_key, "operation.working");
        let json = serde_json::to_value(summary).unwrap();
        assert!(json.get("logs").is_none());
        assert!(json.get("exitCode").is_none());
        assert!(!json.to_string().contains("internal-command-details"));
        engine.finish("failed", Some(7), "internal-command-details".into());
        assert_eq!(engine.summary().unwrap().message_key, "operation.failed");
        assert!(!engine
            .summary()
            .unwrap()
            .message
            .contains("internal-command-details"));
    }
}

#[cfg(test)]
mod manager_update_tests {
    use super::*;
    #[test]
    fn manager_updates_are_fixed_and_never_upgrade_all_packages() {
        for (manager, expected, elevated) in [
            ("macports", vec!["-N", "selfupdate"], true),
            ("homebrew", vec!["update"], false),
            (
                "apt",
                vec![
                    "-y",
                    "--no-remove",
                    "install",
                    "--only-upgrade",
                    "--",
                    "apt",
                ],
                true,
            ),
            (
                "winget",
                vec![
                    "upgrade",
                    "--id",
                    "Microsoft.AppInstaller",
                    "--exact",
                    "--source",
                    "winget",
                    "--disable-interactivity",
                ],
                false,
            ),
        ] {
            let p = plan(&Request {
                manager: manager.into(),
                package: manager.into(),
                action: Action::ManagerUpdate,
            })
            .unwrap();
            assert_eq!(p.args, expected);
            assert_eq!(p.requires_elevation, elevated);
            assert!(plan(&Request {
                manager: manager.into(),
                package: "all".into(),
                action: Action::ManagerUpdate
            })
            .is_err());
        }
    }
}
