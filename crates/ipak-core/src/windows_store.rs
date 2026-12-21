//! Explicit, per-user Microsoft Store consent. Unknown/declined always means WinGet only.
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{sync::Mutex, time::timeout};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Decision {
    #[default]
    Unknown,
    Declined,
    Accepted,
}
#[derive(Clone, Debug, Serialize)]
pub struct Status {
    pub supported: bool,
    pub decision: Decision,
}
#[derive(Default)]
pub struct Consent {
    gate: Mutex<()>,
}
pub const TERMS_URL: &str = "https://aka.ms/microsoft-store-terms-of-transaction";
use crate::managers::winget::NO_APPLICATIONS_FOUND;
pub fn load(path: &Path) -> Result<Decision, String> {
    let db = crate::store::connect(path)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS windows_store_consent (id INTEGER PRIMARY KEY CHECK(id=1), decision TEXT NOT NULL CHECK(decision IN ('declined','accepted')));").map_err(|e| e.to_string())?;
    match db.query_row(
        "SELECT decision FROM windows_store_consent WHERE id=1",
        [],
        |r| r.get::<_, String>(0),
    ) {
        Ok(value) if value == "accepted" => Ok(Decision::Accepted),
        Ok(value) if value == "declined" => Ok(Decision::Declined),
        Ok(_) => Err("Invalid Microsoft Store consent state".into()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(Decision::Unknown),
        Err(e) => Err(e.to_string()),
    }
}
fn save(path: &Path, decision: Decision) -> Result<(), String> {
    load(path)?;
    let value = match decision {
        Decision::Accepted => "accepted",
        Decision::Declined => "declined",
        Decision::Unknown => return Err("Cannot save an undecided consent".into()),
    };
    crate::store::connect(path)?.execute("INSERT INTO windows_store_consent(id,decision) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET decision=excluded.decision", params![value]).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn acceptance_args() -> &'static [&'static str] {
    &[
        "list",
        "--source",
        "msstore",
        "--accept-source-agreements",
        "--disable-interactivity",
    ]
}
fn no_applications(code: Option<i32>) -> bool {
    code.is_some_and(|v| v as u32 == NO_APPLICATIONS_FOUND)
}
impl Consent {
    pub async fn choose(&self, path: &Path, accept: bool) -> Result<Decision, String> {
        if !cfg!(windows) {
            return Err("Microsoft Store is available only on Windows".into());
        }
        let _guard = self.gate.lock().await;
        self.choose_with(path, accept, async {
            let executable =
                crate::managers::runtime::resolve("winget.exe").ok_or("WinGet is not installed")?;
            let mut command = crate::process::command(executable);
            command
                .args(acceptance_args())
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .kill_on_drop(true);
            let status = timeout(Duration::from_secs(60), command.status())
                .await
                .map_err(|_| "Microsoft Store did not respond in time")?
                .map_err(|e| e.to_string())?;
            if status.success() || no_applications(status.code()) {
                Ok(())
            } else {
                Err(format!(
                    "Microsoft Store agreements could not be accepted (exit {}).",
                    status
                        .code()
                        .map_or("unknown".into(), |v| format!("0x{:08X}", v as u32))
                ))
            }
        })
        .await
    }
    async fn choose_with<F: std::future::Future<Output = Result<(), String>>>(
        &self,
        path: &Path,
        accept: bool,
        acceptance: F,
    ) -> Result<Decision, String> {
        // Never store Accepted before WinGet confirms it; failures retain the prior choice.
        let decision = if accept {
            acceptance.await?;
            Decision::Accepted
        } else {
            Decision::Declined
        };
        save(path, decision)?;
        Ok(decision)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn first_launch_decline_failure_retry_and_reopen_preserve_the_choice() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.sqlite");
        let consent = Consent::default();
        assert_eq!(load(&path).unwrap(), Decision::Unknown);
        consent
            .choose_with(&path, false, async {
                panic!("Declining must never run WinGet")
            })
            .await
            .unwrap();
        assert_eq!(load(&path).unwrap(), Decision::Declined);
        assert!(consent
            .choose_with(&path, true, async { Err("offline".into()) })
            .await
            .is_err());
        assert_eq!(load(&path).unwrap(), Decision::Declined);
        consent
            .choose_with(&path, true, async { Ok(()) })
            .await
            .unwrap();
        assert_eq!(load(&path).unwrap(), Decision::Accepted);
        assert_eq!(crate::store::load(&path).unwrap().theme, "dark");
        consent
            .choose_with(&path, false, async {
                panic!("Must not change system agreements")
            })
            .await
            .unwrap();
        assert_eq!(load(&path).unwrap(), Decision::Declined);
    }
    #[test]
    fn only_an_explicit_acceptance_plan_contains_agreement_flags() {
        for enabled in [false, true] {
            assert!(!crate::managers::by_id("winget")
                .unwrap()
                .inventory_command(crate::managers::Context {
                    store_enabled: enabled
                })
                .args
                .contains(&"--accept-source-agreements".to_string()));
        }
        assert_eq!(
            acceptance_args(),
            [
                "list",
                "--source",
                "msstore",
                "--accept-source-agreements",
                "--disable-interactivity"
            ]
        );
        assert!(no_applications(Some(NO_APPLICATIONS_FOUND as i32)));
        assert!(!no_applications(Some(0x8A15_0046_u32 as i32)));
        assert!(!no_applications(None));
    }
}
