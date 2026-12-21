//! Bounded read-only processes shared by all adapters; mutations belong to Engine.
use super::{AdapterFuture, EnvironmentPolicy};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{io::AsyncReadExt, time::timeout};
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ReadPolicy {
    pub successful_exit_codes: &'static [i32],
    pub empty_exit_codes: &'static [u32],
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReadCommand {
    pub binary: PathBuf,
    pub args: Vec<String>,
    pub policy: ReadPolicy,
    pub timeout: Duration,
    pub environment: EnvironmentPolicy,
}
impl ReadCommand {
    pub fn new(binary: impl Into<PathBuf>, args: Vec<String>) -> Self {
        Self {
            binary: binary.into(),
            args,
            policy: ReadPolicy::default(),
            timeout: Duration::from_secs(25),
            environment: EnvironmentPolicy::default(),
        }
    }
    pub fn policy(mut self, policy: ReadPolicy) -> Self {
        self.policy = policy;
        self
    }
    pub fn environment(mut self, environment: EnvironmentPolicy) -> Self {
        self.environment = environment;
        self
    }
    pub fn inventory(mut self) -> Self {
        self.timeout = Duration::from_secs(15);
        self
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReadOutput {
    Text(String),
    Empty,
}
pub trait ReadRunner: Sync {
    fn resolve(&self, binary: &str) -> Option<PathBuf> {
        resolve(binary)
    }
    fn read<'a>(
        &'a self,
        command: &'a ReadCommand,
    ) -> AdapterFuture<'a, Result<ReadOutput, String>>;
}
pub struct NativeRunner;
pub static NATIVE: NativeRunner = NativeRunner;
pub fn resolve(binary: impl AsRef<Path>) -> Option<PathBuf> {
    let candidate = binary.as_ref();
    if candidate.is_absolute() {
        return candidate.is_file().then(|| candidate.to_owned());
    }
    let mut paths: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|v| {
            std::env::split_paths(&v)
                .map(|p| p.join(candidate))
                .collect()
        })
        .unwrap_or_default();
    for dir in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/opt/local/bin",
        "/usr/bin",
    ] {
        paths.push(Path::new(dir).join(candidate));
    }
    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            paths.push(
                PathBuf::from(local)
                    .join("Microsoft/WindowsApps")
                    .join(candidate),
            );
        }
    }
    paths.into_iter().find(|p| p.is_absolute() && p.is_file())
}
impl ReadRunner for NativeRunner {
    fn read<'a>(
        &'a self,
        command: &'a ReadCommand,
    ) -> AdapterFuture<'a, Result<ReadOutput, String>> {
        Box::pin(async move {
            let path = resolve(&command.binary).ok_or("Manager executable was not found")?;
            let mut process = crate::process::command(path);
            command.environment.apply(&mut process);
            let mut child = process
                .args(&command.args)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .env("LC_ALL", "C")
                .env("NO_COLOR", "1")
                .env("TERM", "dumb")
                .spawn()
                .map_err(|e| format!("Manager did not start: {e}"))?;
            let mut stdout = child
                .stdout
                .take()
                .ok_or("Manager output was not captured")?;
            let result = timeout(command.timeout, async {
                let mut bytes = vec![];
                (&mut stdout)
                    .take(8 * 1024 * 1024 + 1)
                    .read_to_end(&mut bytes)
                    .await
                    .map_err(|_| "Could not read manager output".to_owned())?;
                if bytes.len() > 8 * 1024 * 1024 {
                    return Err("Manager output exceeded its limit".into());
                }
                let status = child.wait().await.map_err(|e| e.to_string())?;
                if !status.success() {
                    if status.code().is_some_and(|code| {
                        command.policy.empty_exit_codes.contains(&(code as u32))
                    }) {
                        return Ok(ReadOutput::Empty);
                    }
                    if !(status
                        .code()
                        .is_some_and(|code| command.policy.successful_exit_codes.contains(&code)))
                    {
                        return Err(format!(
                            "Manager returned an error (exit {:?})",
                            status.code()
                        ));
                    }
                }
                Ok(ReadOutput::Text(
                    String::from_utf8_lossy(&bytes).into_owned(),
                ))
            })
            .await;
            match result {
                Ok(Ok(value)) => Ok(value),
                Ok(Err(error)) => {
                    let _ = child.kill().await;
                    Err(error)
                }
                Err(_) => {
                    let _ = child.kill().await;
                    Err("Manager read timed out".into())
                }
            }
        })
    }
}
pub(crate) async fn output(path: &Path, args: &[&str]) -> Result<String, String> {
    let command = ReadCommand::new(path, super::strings(args)).inventory();
    match NATIVE.read(&command).await? {
        ReadOutput::Text(text) => Ok(text),
        ReadOutput::Empty => Ok(String::new()),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    fn script(root: &Path, name: &str, body: &str) -> String {
        let path = root.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        path.to_string_lossy().into()
    }
    #[tokio::test]
    async fn native_reads_enforce_deadlines_output_limits_and_explicit_exit_policy() {
        let root = tempfile::tempdir().unwrap();
        let environment = ReadCommand::new(
            script(
                root.path(),
                "environment",
                "printf '%s' \"$IPAK_ADAPTER_FIXTURE\"",
            ),
            vec![],
        )
        .environment(EnvironmentPolicy {
            values: &[("IPAK_ADAPTER_FIXTURE", "adapter-value")],
            ..EnvironmentPolicy::default()
        });
        assert_eq!(
            NATIVE.read(&environment).await.unwrap(),
            ReadOutput::Text("adapter-value".into())
        );
        let one = ReadCommand::new(
            script(root.path(), "outdated", "printf 'fixture'; exit 1"),
            vec![],
        );
        assert!(NATIVE.read(&one).await.is_err());
        assert_eq!(
            NATIVE
                .read(&one.policy(ReadPolicy {
                    successful_exit_codes: &[1],
                    ..ReadPolicy::default()
                }))
                .await
                .unwrap(),
            ReadOutput::Text("fixture".into())
        );
        let mut slow = ReadCommand::new(script(root.path(), "slow", "exec sleep 30"), vec![]);
        slow.timeout = Duration::from_millis(30);
        assert!(NATIVE.read(&slow).await.unwrap_err().contains("timed out"));
        let huge = ReadCommand::new(
            script(root.path(), "huge", "exec head -c 9000000 /dev/zero"),
            vec![],
        );
        assert!(NATIVE.read(&huge).await.unwrap_err().contains("limit"));
    }
}
