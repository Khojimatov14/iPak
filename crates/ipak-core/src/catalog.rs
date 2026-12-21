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
        let mut report = SearchReport::default();
        for (kind, task) in tasks {
            match task.await {
                Ok(Ok(mut items)) => {
                    items.sort_by_key(|p| (p.package.to_lowercase() != query.to_lowercase(), p.package.len(), p.package.to_lowercase()));
                    if items.len() > 60 { report.truncated = true; }
                    report.packages.extend(items.into_iter().take(60));
                }
                _ => report.issues.push(Issue { manager: kind.id.into(), message: format!("{} catalog could not be searched. Try again after checking the manager connection.", kind.name) }),
            }
        }
        report.packages.sort_by_key(|p| {
            (
                p.package.to_lowercase() != query.to_lowercase(),
                p.package.len(),
                p.package.to_lowercase(),
                p.manager.clone(),
            )
        });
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
