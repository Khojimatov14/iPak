use crate::Preferences;
use rusqlite::{params, Connection};
use std::path::Path;
pub(crate) fn connect(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let db = Connection::open(path).map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);").map_err(|e|e.to_string())?;
    Ok(db)
}
pub fn load(path: &Path) -> Result<Preferences, String> {
    let db = connect(path)?;
    let result = db.query_row("SELECT value FROM preferences WHERE id=1", [], |row| {
        row.get::<_, String>(0)
    });
    match result {
        Ok(json) => serde_json::from_str(&json).map_err(|e| e.to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(Preferences::default()),
        Err(e) => Err(e.to_string()),
    }
}
pub fn save(path: &Path, prefs: &Preferences) -> Result<(), String> {
    if !["dark", "light"].contains(&prefs.theme.as_str()) {
        return Err("Invalid theme".into());
    }
    if prefs.language.len() > 35
        || prefs.language.is_empty()
        || !prefs
            .language
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return Err("Invalid language".into());
    }
    let db = connect(path)?;
    let json = serde_json::to_string(prefs).map_err(|e| e.to_string())?;
    db.execute("INSERT INTO preferences(id,value) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET value=excluded.value",params![json]).map_err(|e|e.to_string())?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn old_settings_keep_appearance_and_default_to_system_language() {
        let prefs: Preferences =
            serde_json::from_str(r#"{"theme":"light","compact":true,"reduceMotion":true}"#)
                .unwrap();
        assert_eq!(prefs.language, "system");
        assert_eq!(prefs.theme, "light");
        assert!(prefs.compact && prefs.reduce_motion);
    }
    #[test]
    fn settings_round_trip() {
        let path = std::env::temp_dir().join(format!(
            "ipak-store-{}-{}.sqlite",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        assert_eq!(load(&path).unwrap().theme, "dark");
        save(
            &path,
            &Preferences {
                theme: "light".into(),
                compact: true,
                reduce_motion: false,
                language: "uz".into(),
            },
        )
        .unwrap();
        assert!(load(&path).unwrap().compact);
        assert_eq!(load(&path).unwrap().language, "uz");
        assert_eq!(load(&path).unwrap().theme, "light");
        std::fs::remove_file(path).ok();
    }
}
