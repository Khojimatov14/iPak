//! Durable handoff receipt: installer launch is not proof of installation success.
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::Path;
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attempt {
    pub from_version: String,
    pub target_version: String,
    pub started_at: i64,
    pub current_version: String,
}
fn connect(path: &Path) -> Result<Connection, String> {
    let db = crate::store::connect(path)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS app_update_attempt (id INTEGER PRIMARY KEY CHECK(id=1), from_version TEXT NOT NULL, target_version TEXT NOT NULL, started_at INTEGER NOT NULL);").map_err(|e| e.to_string())?;
    Ok(db)
}
pub fn prepare(path: &Path, from: &str, target: &str) -> Result<(), String> {
    if from.len() > 64
        || target.len() > 64
        || semver::Version::parse(target).map_err(|e| e.to_string())?
            <= semver::Version::parse(from).map_err(|e| e.to_string())?
    {
        return Err("Invalid update version".into());
    }
    let started = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as i64;
    connect(path)?.execute("INSERT INTO app_update_attempt VALUES(1,?1,?2,?3) ON CONFLICT(id) DO UPDATE SET from_version=excluded.from_version,target_version=excluded.target_version,started_at=excluded.started_at", params![from,target,started]).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn incomplete(path: &Path, current: &str) -> Result<Option<Attempt>, String> {
    let mut db = connect(path)?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let attempt = tx
        .query_row(
            "SELECT from_version,target_version,started_at FROM app_update_attempt WHERE id=1",
            [],
            |row| {
                Ok(Attempt {
                    from_version: row.get(0)?,
                    target_version: row.get(1)?,
                    started_at: row.get(2)?,
                    current_version: current.to_owned(),
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let current_version = semver::Version::parse(current).map_err(|e| e.to_string())?;
    let target = attempt
        .as_ref()
        .map(|attempt| semver::Version::parse(&attempt.target_version))
        .transpose()
        .map_err(|e| e.to_string())?;
    let result = match attempt {
        // A new enough executable confirms completion, including a later manual upgrade.
        Some(_) if target.is_some_and(|target| current_version >= target) => {
            tx.execute("DELETE FROM app_update_attempt WHERE id=1", [])
                .map_err(|e| e.to_string())?;
            None
        }
        other => other,
    };
    tx.commit().map_err(|e| e.to_string())?;
    Ok(result)
}
pub fn clear(path: &Path) -> Result<(), String> {
    connect(path)?
        .execute("DELETE FROM app_update_attempt WHERE id=1", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failed_handoff_is_visible_on_old_version_but_cleared_on_new_executable() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("ipak.sqlite");
        assert!(incomplete(&path, "0.1.0-beta.3").unwrap().is_none());
        prepare(&path, "0.1.0-beta.3", "0.1.0").unwrap();
        let saved = incomplete(&path, "0.1.0-beta.3").unwrap().unwrap();
        assert_eq!(saved.target_version, "0.1.0");
        assert_eq!(
            incomplete(&path, "0.1.0-beta.2")
                .unwrap()
                .unwrap()
                .current_version,
            "0.1.0-beta.2"
        );
        assert!(saved.started_at > 0);
        assert!(incomplete(&path, "0.1.0-beta.3").unwrap().is_some());
        assert!(incomplete(&path, "0.1.0").unwrap().is_none());
        assert!(incomplete(&path, "0.1.0-beta.3").unwrap().is_none());
        assert_eq!(crate::store::load(&path).unwrap().theme, "dark");
    }
    #[test]
    fn failed_install_and_dismiss_can_clear_a_receipt_without_touching_preferences() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("ipak.sqlite");
        prepare(&path, "0.1.0", "0.1.1").unwrap();
        assert!(prepare(&path, "0.1.0", "../bad").is_err());
        assert_eq!(
            incomplete(&path, "0.1.0").unwrap().unwrap().target_version,
            "0.1.1"
        );
        clear(&path).unwrap();
        assert!(incomplete(&path, "0.1.0").unwrap().is_none());
        assert!(prepare(&path, "0.1.0", "0.1.0").is_err());
    }
}
