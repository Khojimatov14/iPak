//! Local package-manager orchestration with fixed argument plans.
use serde::{Deserialize, Serialize};

pub mod admin_session;
pub mod app_update_state;
pub mod authorization;
pub mod catalog;
pub mod feedback;
pub mod localization;
pub mod manager_updates;
pub mod managers;
pub mod operations;
mod process;
pub mod projects;
pub mod store;
pub mod windows_store;
pub mod workspace_store;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    pub theme: String,
    pub compact: bool,
    pub reduce_motion: bool,
    #[serde(default = "default_language")]
    pub language: String,
}
fn default_language() -> String {
    "system".into()
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            compact: false,
            reduce_motion: false,
            language: default_language(),
        }
    }
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manager {
    pub id: String,
    pub name: String,
    pub available: bool,
    pub version: Option<String>,
    pub package_count: usize,
    pub error: Option<String>,
    pub capabilities: managers::Capabilities,
    pub install_url: &'static str,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPackage {
    pub id: String,
    pub name: String,
    pub version: String,
    pub manager: String,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dashboard {
    pub platform: String,
    pub arch: String,
    pub managers: Vec<Manager>,
    pub packages: Vec<InstalledPackage>,
    pub scanned_at: u64,
}
#[derive(Debug)]
pub struct OperationPlan {
    pub executable: String,
    pub args: Vec<String>,
    pub requires_elevation: bool,
}
pub async fn dashboard() -> Dashboard {
    dashboard_with_store(false).await
}
pub async fn dashboard_with_store(store_enabled: bool) -> Dashboard {
    let context = managers::Context { store_enabled };
    let tasks: Vec<_> = managers::for_os(std::env::consts::OS)
        .map(|adapter| tokio::spawn(async move { adapter.detect(context).await }))
        .collect();
    let mut managers = vec![];
    let mut packages = vec![];
    for task in tasks {
        if let Ok((manager, inventory)) = task.await {
            managers.push(manager);
            packages.extend(inventory);
        }
    }
    packages.sort_by_key(|a| a.name.to_lowercase());
    Dashboard {
        platform: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
        managers,
        packages,
        scanned_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
    }
}
pub fn validate_package(package: &str) -> Result<(), String> {
    if package.is_empty()
        || package.contains("..")
        || package.len() > 128
        || !package
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._+-@/:".contains(&b))
        || !package.as_bytes()[0].is_ascii_alphanumeric()
    {
        return Err("Invalid package identifier".into());
    }
    Ok(())
}
