//! Read-only manager catalog and update adapters. Native identifiers remain qualified.
use crate::managers::{self, runtime::NATIVE};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Package {
    pub id: String,
    pub package: String,
    pub name: String,
    pub manager: String,
    pub description: String,
    pub version: Option<String>,
    pub category: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    pub manager: String,
    pub package: String,
    pub installed_version: String,
    pub available_version: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct Issue {
    pub manager: String,
    pub message: String,
}
#[derive(Clone, Default, Debug, Serialize)]
pub struct SearchReport {
    pub packages: Vec<Package>,
    pub issues: Vec<Issue>,
    pub truncated: bool,
}
#[derive(Clone, Default, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReport {
    pub packages: Vec<Update>,
    pub issues: Vec<Issue>,
    pub checked_managers: Vec<String>,
}
pub struct Catalog {
    cache: Mutex<HashMap<(String, String), (Instant, SearchReport)>>,
    gate: Semaphore,
}
impl Default for Catalog {
    fn default() -> Self {
        Self::new()
    }
}
impl Catalog {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
            gate: Semaphore::new(2),
        }
    }
    pub async fn search(
        &self,
        query: String,
        manager: Option<String>,
    ) -> Result<SearchReport, String> {
        let query = query.trim().to_string();
        validate_query(&query)?;
        let manager = manager.filter(|m| m != "all").unwrap_or_default();
        if !manager.is_empty()
            && !managers::for_os(std::env::consts::OS).any(|adapter| {
                adapter.metadata().id == manager && adapter.metadata().capabilities.search
            })
        {
            return Err("This manager is not supported on your system.".into());
        }
        let key = (manager.clone(), query.to_lowercase());
        if let Some((time, report)) = self.cache.lock().unwrap().get(&key) {
            if time.elapsed() < Duration::from_secs(60) {
                return Ok(report.clone());
            }
        }
        let _permit = self
            .gate
            .acquire()
            .await
            .map_err(|_| "Catalog service is unavailable")?;
        let mut tasks = vec![];
        let mut report = SearchReport::default();
        for adapter in managers::for_os(std::env::consts::OS)
            .filter(|adapter| adapter.metadata().capabilities.search)
        {
            if (manager.is_empty() || adapter.metadata().id == manager)
                && adapter.resolve_command(adapter.metadata().binary).is_some()
            {
                let q = query.clone();
                tasks.push((
                    adapter.metadata(),
                    tokio::spawn(async move { managers::search(adapter, &q, &NATIVE).await }),
                ));
            }
        }
        if tasks.is_empty() && !manager.is_empty() {
            report.issues.push(Issue {
                manager: manager.clone(),
                message: "The selected package manager is unavailable. Check its connection and try again.".into(),
            });
        }
        for (kind, task) in tasks {
            match task.await {
                Ok(Ok(mut items)) => {
                    items.sort_by_key(|p| search_rank(p, &query));
                    if items.len() > 60 { report.truncated = true; }
                    report.packages.extend(items.into_iter().take(60));
                }
                _ => report.issues.push(Issue { manager: kind.id.into(), message: format!("{} catalog could not be searched. Try again after checking the manager connection.", kind.name) }),
            }
        }
        report.packages.sort_by_key(|p| search_rank(p, &query));
        if report.packages.len() > 120 {
            report.packages.truncate(120);
            report.truncated = true;
        }
        let mut cache = self.cache.lock().unwrap();
        if cache.len() > 64 {
            cache.clear();
        }
        cache.insert(key, (Instant::now(), report.clone()));
        Ok(report)
    }
    pub async fn updates(&self) -> UpdateReport {
        let _permit = self.gate.acquire().await.unwrap();
        let mut tasks = vec![];
        for adapter in managers::for_os(std::env::consts::OS).filter(|adapter| {
            adapter.metadata().scope == managers::Scope::System
                && adapter.metadata().capabilities.update
        }) {
            if adapter.resolve_command(adapter.metadata().binary).is_some() {
                tasks.push((
                    adapter.metadata(),
                    tokio::spawn(async move { managers::updates(adapter, &NATIVE).await }),
                ));
            }
        }
        let mut report = UpdateReport::default();
        for (kind, task) in tasks {
            match task.await {
                Ok(Ok(items)) => {
                    report.checked_managers.push(kind.id.into());
                    report.packages.extend(items);
                }
                _ => report.issues.push(Issue {
                    manager: kind.id.into(),
                    message: format!("Updates for {} could not be checked. Try again.", kind.name),
                }),
            }
        }
        report
    }
}
// Rank display names and native identifiers without changing package identity.
fn search_rank(
    package: &Package,
    query: &str,
) -> (u8, bool, std::cmp::Reverse<Vec<u32>>, usize, String, String) {
    fn compact(value: &str) -> String {
        value
            .to_lowercase()
            .chars()
            .filter(|c| !" ._-".contains(*c))
            .collect()
    }
    let query = query.to_lowercase();
    let name = package.name.to_lowercase();
    let id = package.package.to_lowercase();
    let compact_query = compact(&query);
    let word_prefix = |value: &str| {
        value
            .strip_prefix(&query)
            .is_some_and(|suffix| suffix.chars().next().is_some_and(|c| !c.is_alphanumeric()))
    };
    let rank = if query.is_empty() || name == query || id == query {
        0
    } else if compact(&name) == compact_query || compact(&id) == compact_query {
        1
    } else if word_prefix(&name) || word_prefix(&id) {
        2
    } else if name.starts_with(&query)
        || id.starts_with(&query)
        || compact(&name).starts_with(&compact_query)
        || compact(&id).starts_with(&compact_query)
    {
        3
    } else if name.contains(&query) || id.contains(&query) {
        4
    } else if compact(&name).contains(&compact_query) || compact(&id).contains(&compact_query) {
        5
    } else {
        6
    };
    // Only compare numeric suffixes of the same display-name family. The native
    // IDs remain distinct and continue to qualify every operation.
    let version = name.rsplit_once(' ').and_then(|(family, suffix)| {
        if compact(family) != compact_query {
            return None;
        }
        suffix
            .split('.')
            .map(|part| {
                if !part.is_empty() && part.bytes().all(|c| c.is_ascii_digit()) {
                    part.parse::<u32>().ok()
                } else {
                    None
                }
            })
            .collect::<Option<Vec<_>>>()
    });
    (
        rank,
        version.is_none(),
        std::cmp::Reverse(version.unwrap_or_default()),
        package.package.len(),
        id,
        package.manager.clone(),
    )
}

fn validate_query(query: &str) -> Result<(), String> {
    if query.len() > 80
        || (!query.is_empty() && query.chars().count() < 2)
        || !query
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || " ._+-@/".contains(c))
        || query.starts_with('-')
    {
        return Err("Use 2–80 letters, numbers, spaces or package-name punctuation.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn catalog_queries_keep_their_validation_boundary() {
        for query in ["git", "c++", "python3.14", ""] {
            assert!(validate_query(query).is_ok());
        }
        for query in ["g", "--help", "git;whoami", "a\nb", "$(whoami)"] {
            assert!(validate_query(query).is_err());
        }
        assert!(validate_query(&"x".repeat(81)).is_err());
    }
    #[test]
    fn relevance_uses_names_and_ids_without_merging_versions() {
        let make = |id: &str, name: &str| Package {
            id: format!("winget:{id}"),
            package: id.into(),
            name: name.into(),
            manager: "winget".into(),
            description: String::new(),
            version: None,
            category: "Development".into(),
        };
        let python = make("Python.Python.3.12", "Python 3.12");
        let other = make("Python.Python.3.13", "Python 3.13");
        let tagged = make("A.Tool", "Unrelated tool");
        for query in ["python", "Python", "python 3.12", "Python.Python.3.12"] {
            assert!(search_rank(&python, query) < search_rank(&tagged, query));
        }
        assert!(search_rank(&python, "python 3.12") < search_rank(&other, "python 3.12"));
        assert!(search_rank(&other, "python") < search_rank(&python, "python"));
        assert!(
            search_rank(&python, "python")
                < search_rank(&make("Python.Launcher", "Python Launcher"), "python")
        );
        assert!(search_rank(&make("7zip.7zip", "7-Zip"), "7zip") < search_rank(&tagged, "7zip"));
        assert!(
            search_rank(&make("OpenJS.NodeJS", "Node.js"), "nodejs")
                < search_rank(&tagged, "nodejs")
        );
        assert_ne!(python.id, other.id);
        assert!(
            search_rank(&make("OpenJS.NodeJS.10", "Node.js 10"), "node")
                < search_rank(&make("Noderr.Micronode", "Noderr Micronode"), "node")
        );
    }
    #[tokio::test]
    async fn unsupported_catalogs_are_rejected_before_executing_any_adapter() {
        let service = Catalog::new();
        assert!(service
            .search("git".into(), Some("shell".into()))
            .await
            .is_err());
        assert!(service
            .search("pip".into(), Some("pip".into()))
            .await
            .is_err());
    }
    #[cfg(target_os = "windows")]
    #[tokio::test]
    #[ignore = "requires an installed WinGet catalog; read-only integration"]
    async fn live_windows_winget_searches_preserve_names_and_versioned_ids() {
        let service = Catalog::new();
        for (query, expected) in [
            ("python", "Python.Python.3.12"),
            ("Python", "Python.Python.3.12"),
            ("python 3.12", "Python.Python.3.12"),
            ("node", "OpenJS.NodeJS.10"),
            ("nodejs", "OpenJS.NodeJS"),
            ("7zip", "7zip.7zip"),
        ] {
            let report = service
                .search(query.into(), Some("winget".into()))
                .await
                .unwrap();
            assert!(report.issues.is_empty(), "{query}: {:?}", report.issues);
            assert!(
                report.packages.iter().any(|p| p.package == expected),
                "{query}"
            );
            if query == "python 3.12" {
                assert_eq!(report.packages[0].package, expected);
                assert_eq!(report.packages[0].name, "Python 3.12");
            }
        }
        let report = service
            .search("c++".into(), Some("winget".into()))
            .await
            .unwrap();
        assert!(report.issues.is_empty());
        assert!(!report.packages.is_empty());
    }
    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[ignore = "requires an installed MacPorts catalog; read-only integration"]
    async fn live_macports_catalog_search_and_updates() {
        assert!(managers::runtime::resolve("port").is_some());
        let service = Catalog::new();
        let report = service
            .search("ffmpeg".into(), Some("macports".into()))
            .await
            .unwrap();
        assert!(report.issues.is_empty());
        assert!(report
            .packages
            .iter()
            .any(|p| p.package == "ffmpeg" && p.manager == "macports" && p.version.is_some()));
        let featured = service
            .search(String::new(), Some("macports".into()))
            .await
            .unwrap();
        assert!(featured.issues.is_empty());
        assert!(featured.packages.len() >= 4);
        assert!(service
            .updates()
            .await
            .checked_managers
            .contains(&"macports".into()));
    }
}
