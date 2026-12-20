//! SQLite persistence for display caches, activity summaries and pinned packages.
//! Existing preferences/project grants are separate and are never replaced here.
use rusqlite::{params, Connection, TransactionBehavior};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
};

const CACHE_NAMES: &[(&str, usize)] = &[
    ("catalog", 24),
    ("inventory", 1),
    ("updates", 1),
    ("environments", 12),
    ("global-pip", 1),
];
const MAX_BYTES: usize = 8 * 1024 * 1024;
fn open(path: &Path) -> Result<Connection, String> {
    let db = crate::store::connect(path)?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|e| e.to_string())?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS package_cache (
        namespace TEXT NOT NULL, cache_key TEXT NOT NULL, saved_at INTEGER NOT NULL,
        data_json TEXT NOT NULL, PRIMARY KEY(namespace, cache_key));
        CREATE TABLE IF NOT EXISTS activity_history (
        id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data_json TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS pinned_packages (
        id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL, data_json TEXT);",
    )
    .map_err(|e| e.to_string())?;
    Ok(db)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CachedValue {
    saved_at: i64,
    data: Value,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pins {
    ids: Vec<String>,
    items: Vec<Value>,
}
fn text(value: &Value, key: &str, limit: usize) -> bool {
    value
        .get(key)
        .and_then(Value::as_str)
        .is_some_and(|s| !s.is_empty() && s.len() <= limit)
}
fn cache_valid(namespace: &str, data: &Value) -> bool {
    if !data.is_object() || !data.get("packages").is_some_and(Value::is_array) {
        return false;
    }
    match namespace {
        "catalog" => {
            data.get("issues").is_some_and(Value::is_array)
                && data.get("truncated").is_some_and(Value::is_boolean)
        }
        "inventory" => {
            data.get("managers").is_some_and(Value::is_array)
                && data.get("platform").is_some_and(Value::is_string)
                && data.get("arch").is_some_and(Value::is_string)
        }
        "updates" => {
            data.get("issues").is_some_and(Value::is_array)
                && data.get("checkedManagers").is_some_and(Value::is_array)
        }
        "environments" | "global-pip" => {
            data.get("outdated").is_some_and(Value::is_array)
                && (namespace != "global-pip" || text(data, "python", 32768))
        }
        _ => false,
    }
}
fn valid_time(value: &Value) -> bool {
    let Some(time) = value.get("time").and_then(Value::as_str) else {
        return false;
    };
    let bytes = time.as_bytes();
    bytes.len() == 24
        && bytes.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            10 => *c == b'T',
            13 | 16 => *c == b':',
            19 => *c == b'.',
            23 => *c == b'Z',
            _ => c.is_ascii_digit(),
        })
}
fn activity_valid(value: &Value) -> bool {
    text(value, "id", 128)
        && valid_time(value)
        && value
            .get("kind")
            .and_then(Value::as_str)
            .is_some_and(|k| ["scan", "settings", "operation"].contains(&k))
        && ["titleKey", "detailKey", "detail"].iter().all(|key| {
            value
                .get(key)
                .is_none_or(|v| v.as_str().is_some_and(|s| s.len() <= 4096))
        })
        && value.get("operation").is_none_or(|op| {
            ["action", "status", "name"]
                .iter()
                .all(|k| text(op, k, 1024))
        })
}

/// Read all persisted display state before mounting the frontend. No legacy WebView
/// data is imported; a fresh installation intentionally starts with empty tables.
pub fn load(path: &Path) -> Result<BTreeMap<String, String>, String> {
    let mut db = open(path)?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let mut values = BTreeMap::new();
    for (namespace, _) in CACHE_NAMES {
        let mut statement = tx.prepare("SELECT cache_key,saved_at,data_json FROM package_cache WHERE namespace=?1 ORDER BY saved_at DESC,cache_key").map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([namespace], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        let mut records = Vec::new();
        for row in rows {
            let (key, saved_at, raw) = row.map_err(|e| e.to_string())?;
            let data: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            records.push(json!([key, { "savedAt": saved_at, "data": data }]));
        }
        values.insert(
            format!("cache:{namespace}"),
            Value::Array(records).to_string(),
        );
    }
    let mut activities = Vec::new();
    {
        let mut statement = tx
            .prepare("SELECT data_json FROM activity_history ORDER BY position")
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for raw in rows {
            activities.push(
                serde_json::from_str::<Value>(&raw.map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?,
            );
        }
    }
    values.insert("activity".into(), Value::Array(activities).to_string());
    let (mut ids, mut items) = (Vec::new(), Vec::new());
    {
        let mut statement = tx
            .prepare("SELECT id,data_json FROM pinned_packages ORDER BY position")
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (id, raw) = row.map_err(|e| e.to_string())?;
            ids.push(id);
            if let Some(raw) = raw {
                items.push(serde_json::from_str::<Value>(&raw).map_err(|e| e.to_string())?);
            }
        }
    }
    values.insert(
        "pins".into(),
        json!({ "ids": ids, "items": items }).to_string(),
    );
    tx.commit().map_err(|e| e.to_string())?;
    Ok(values)
}

/// Replace one bounded logical document in a transaction. Validation and any SQL
/// failure leave the previously committed rows intact, including an unpin/clear.
pub fn save(path: &Path, key: &str, raw: &str) -> Result<(), String> {
    if raw.len() > MAX_BYTES {
        return Err("Saved workspace data is too large.".into());
    }
    let mut db = open(path)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    if let Some(namespace) = key.strip_prefix("cache:") {
        let limit = CACHE_NAMES
            .iter()
            .find(|(name, _)| *name == namespace)
            .map(|(_, limit)| *limit)
            .ok_or("Unknown package cache.")?;
        let rows: Vec<(String, CachedValue)> =
            serde_json::from_str(raw).map_err(|e| e.to_string())?;
        let mut unique = HashSet::new();
        if rows.len() > limit
            || rows.iter().any(|(key, value)| {
                key.len() > 2048
                    || !unique.insert(key)
                    || value.saved_at < 0
                    || !cache_valid(namespace, &value.data)
            })
        {
            return Err("Invalid package cache.".into());
        }
        tx.execute("DELETE FROM package_cache WHERE namespace=?1", [namespace])
            .map_err(|e| e.to_string())?;
        for (key, value) in rows {
            tx.execute("INSERT INTO package_cache(namespace,cache_key,saved_at,data_json) VALUES (?1,?2,?3,?4)", params![namespace, key, value.saved_at, value.data.to_string()]).map_err(|e| e.to_string())?;
        }
    } else if key == "activity" {
        let rows: Vec<Value> = serde_json::from_str(raw).map_err(|e| e.to_string())?;
        let mut unique = HashSet::new();
        if rows.len() > 240
            || rows.iter().any(|row| {
                !activity_valid(row) || !unique.insert(row["id"].as_str().unwrap_or_default())
            })
        {
            return Err("Invalid activity history.".into());
        }
        tx.execute("DELETE FROM activity_history", [])
            .map_err(|e| e.to_string())?;
        for (position, row) in rows.iter().enumerate() {
            tx.execute(
                "INSERT INTO activity_history(id,position,data_json) VALUES (?1,?2,?3)",
                params![row["id"].as_str(), position as i64, row.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    } else if key == "pins" {
        let pins: Pins = serde_json::from_str(raw).map_err(|e| e.to_string())?;
        let unique: HashSet<_> = pins.ids.iter().map(String::as_str).collect();
        if pins.ids.len() > 4096
            || pins.items.len() > pins.ids.len()
            || unique.len() != pins.ids.len()
            || pins.ids.iter().any(|id| id.is_empty() || id.len() > 512)
        {
            return Err("Invalid pinned packages.".into());
        }
        let mut items = BTreeMap::new();
        for item in &pins.items {
            let id = item
                .get("id")
                .and_then(Value::as_str)
                .ok_or("Invalid pinned package.")?;
            if !unique.contains(id)
                || !["package", "name", "manager", "icon", "color"]
                    .iter()
                    .all(|k| text(item, k, 4096))
                || items.insert(id, item).is_some()
            {
                return Err("Invalid pinned package metadata.".into());
            }
        }
        tx.execute("DELETE FROM pinned_packages", [])
            .map_err(|e| e.to_string())?;
        for (position, id) in pins.ids.iter().enumerate() {
            tx.execute(
                "INSERT INTO pinned_packages(id,position,data_json) VALUES (?1,?2,?3)",
                params![
                    id,
                    position as i64,
                    items.get(id.as_str()).map(|item| item.to_string())
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    } else {
        return Err("Unknown saved workspace key.".into());
    }
    tx.commit().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn file() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ipak.sqlite");
        (dir, path)
    }
    fn pin(id: &str) -> Value {
        json!({"id":id,"package":"jq","name":"jq","manager":"macports","icon":"box","color":"#aaa","description":"JSON","version":"1","category":"Development"})
    }
    fn activity(id: &str) -> Value {
        json!({"id":id,"kind":"operation","time":"2026-12-21T01:00:00.000Z","detail":"MacPorts","operation":{"action":"remove","status":"succeeded","name":"jq"}})
    }
    fn catalog() -> Value {
        json!([["all",{"savedAt":42,"data":{"packages":[],"issues":[],"truncated":false}}]])
    }
    #[test]
    fn starts_empty_and_round_trips_all_three_tables_across_reopening() {
        let (_dir, path) = file();
        let empty = load(&path).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&empty["pins"]).unwrap(),
            json!({"ids":[],"items":[]})
        );
        assert_eq!(empty["activity"], "[]");
        save(&path, "cache:catalog", &catalog().to_string()).unwrap();
        save(&path, "activity", &json!([activity("one")]).to_string()).unwrap();
        save(
            &path,
            "pins",
            &json!({"ids":["macports:jq"],"items":[pin("macports:jq")]}).to_string(),
        )
        .unwrap();
        let reopened = load(&path).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&reopened["cache:catalog"]).unwrap(),
            catalog()
        );
        assert_eq!(
            serde_json::from_str::<Value>(&reopened["activity"]).unwrap(),
            json!([activity("one")])
        );
        assert_eq!(
            serde_json::from_str::<Value>(&reopened["pins"]).unwrap()["items"][0],
            pin("macports:jq")
        );
        let db = Connection::open(&path).unwrap();
        for table in ["package_cache", "activity_history", "pinned_packages"] {
            assert_eq!(
                db.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r
                    .get::<_, i64>(0))
                    .unwrap(),
                1
            );
        }
    }
    #[test]
    fn empty_authoritative_writes_do_not_resurrect_caches_unpinned_packages_or_history() {
        let (_dir, path) = file();
        save(&path, "cache:catalog", &catalog().to_string()).unwrap();
        save(&path, "activity", &json!([activity("one")]).to_string()).unwrap();
        save(
            &path,
            "pins",
            &json!({"ids":["a"],"items":[pin("a")]}).to_string(),
        )
        .unwrap();
        save(&path, "cache:catalog", "[]").unwrap();
        save(&path, "activity", "[]").unwrap();
        save(&path, "pins", r#"{"ids":[],"items":[]}"#).unwrap();
        let reopened = load(&path).unwrap();
        assert_eq!(reopened["cache:catalog"], "[]");
        assert_eq!(reopened["activity"], "[]");
        assert_eq!(
            serde_json::from_str::<Value>(&reopened["pins"]).unwrap()["ids"],
            json!([])
        );
    }
    #[test]
    fn failed_sql_write_rolls_back_the_entire_replacement() {
        let (_dir, path) = file();
        let before = json!({"ids":["old"],"items":[pin("old")]});
        save(&path, "pins", &before.to_string()).unwrap();
        Connection::open(&path).unwrap().execute_batch("CREATE TRIGGER reject_pin BEFORE INSERT ON pinned_packages WHEN NEW.id='bad' BEGIN SELECT RAISE(ABORT,'fixture'); END;").unwrap();
        assert!(save(
            &path,
            "pins",
            &json!({"ids":["new","bad"],"items":[pin("new"),pin("bad")]}).to_string()
        )
        .is_err());
        assert_eq!(
            serde_json::from_str::<Value>(&load(&path).unwrap()["pins"]).unwrap(),
            before
        );
    }
    #[test]
    fn malformed_duplicate_and_unbounded_writes_leave_committed_state_untouched() {
        let (_dir, path) = file();
        save(&path, "cache:catalog", &catalog().to_string()).unwrap();
        save(&path, "activity", &json!([activity("good")]).to_string()).unwrap();
        let before = load(&path).unwrap();
        assert!(save(&path, "cache:catalog", "not-json").is_err());
        assert!(save(
            &path,
            "cache:catalog",
            &json!([["x",{"savedAt":1,"data":{}}]]).to_string()
        )
        .is_err());
        assert!(save(&path, "cache:inventory", &catalog().to_string()).is_err());
        assert!(save(
            &path,
            "activity",
            &json!([activity("same"), activity("same")]).to_string()
        )
        .is_err());
        assert!(save(
            &path,
            "activity",
            &json!((0..241)
                .map(|i| activity(&i.to_string()))
                .collect::<Vec<_>>())
            .to_string()
        )
        .is_err());
        assert!(save(&path, "pins", r#"{"ids":["a","a"],"items":[]}"#).is_err());
        assert!(save(&path, "preferences", "{}").is_err());
        assert!(save(&path, "cache:catalog; DROP TABLE preferences;", "[]").is_err());
        assert_eq!(load(&path).unwrap(), before);
    }
    #[test]
    fn preferences_project_connections_and_source_files_are_untouched() {
        let (_dir, path) = file();
        let project = tempfile::tempdir().unwrap();
        std::fs::write(project.path().join("requirements.txt"), "# user file\n").unwrap();
        let preferences = crate::Preferences {
            theme: "light".into(),
            compact: true,
            reduce_motion: false,
            language: "uz".into(),
        };
        crate::store::save(&path, &preferences).unwrap();
        let selected = crate::projects::Projects::open(&path)
            .unwrap()
            .select(project.path().into())
            .unwrap();
        save(&path, "pins", r#"{"ids":[],"items":[]}"#).unwrap();
        load(&path).unwrap();
        assert_eq!(
            serde_json::to_value(crate::store::load(&path).unwrap()).unwrap(),
            serde_json::to_value(preferences).unwrap()
        );
        assert_eq!(
            crate::projects::Projects::open(&path).unwrap().list()[0].id,
            selected.id
        );
        assert_eq!(
            std::fs::read_to_string(project.path().join("requirements.txt")).unwrap(),
            "# user file\n"
        );
    }
}
