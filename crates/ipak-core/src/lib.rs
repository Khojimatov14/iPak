//! Local package-manager orchestration with fixed argument plans.
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::time::timeout;

pub mod admin_session;
pub mod authorization;
pub mod catalog;
pub mod feedback;
pub mod localization;
pub mod manager_updates;
pub mod operations;
pub mod pip;
mod process;
pub mod projects;
pub mod store;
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
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPlan {
    pub manager: String,
    pub executable: String,
    pub args: Vec<String>,
    pub requires_elevation: bool,
    pub executable_enabled: bool,
}
#[derive(Clone, Copy, Debug)]
pub enum ManagerKind {
    Brew,
    MacPorts,
    Winget,
    Apt,
}
impl ManagerKind {
    fn id(self) -> &'static str {
        match self {
            Self::Brew => "homebrew",
            Self::MacPorts => "macports",
            Self::Winget => "winget",
            Self::Apt => "apt",
        }
    }
    fn name(self) -> &'static str {
        match self {
            Self::Brew => "Homebrew",
            Self::MacPorts => "MacPorts",
            Self::Winget => "WinGet",
            Self::Apt => "APT",
        }
    }
    fn binary(self) -> &'static str {
        match self {
            Self::Brew => "brew",
            Self::MacPorts => "port",
            Self::Winget => "winget.exe",
            Self::Apt => "apt",
        }
    }
    fn version_args(self) -> &'static [&'static str] {
        match self {
            Self::MacPorts => &["version"],
            _ => &["--version"],
        }
    }
    fn inventory_args(self) -> &'static [&'static str] {
        match self {
            Self::Brew => &["list", "--formula", "--versions"],
            Self::MacPorts => &["-q", "installed", "active"],
            Self::Winget => &["list", "--disable-interactivity"],
            Self::Apt => &[
                "-W",
                "-f=${db:Status-Status}\t${binary:Package}\t${Version}\n",
            ],
        }
    }
}
fn kinds(os: &str) -> Vec<ManagerKind> {
    match os {
        "macos" => vec![ManagerKind::Brew, ManagerKind::MacPorts],
        "windows" => vec![ManagerKind::Winget],
        "linux" => vec![ManagerKind::Apt],
        _ => vec![],
    }
}
fn resolve(binary: &str) -> Option<PathBuf> {
    let mut paths: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|v| std::env::split_paths(&v).map(|p| p.join(binary)).collect())
        .unwrap_or_default();
    for dir in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/opt/local/bin",
        "/usr/bin",
    ] {
        paths.push(Path::new(dir).join(binary));
    }
    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            paths.push(
                PathBuf::from(local)
                    .join("Microsoft/WindowsApps")
                    .join(binary),
            );
        }
    }
    paths.into_iter().find(|p| p.is_absolute() && p.is_file())
}
async fn output(path: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = process::command(path);
    cmd.args(args)
        .kill_on_drop(true)
        .env("HOMEBREW_NO_AUTO_UPDATE", "1")
        .env("NO_COLOR", "1")
        .env("LC_ALL", "C");
    let result = timeout(Duration::from_secs(15), cmd.output())
        .await
        .map_err(|_| "Manager did not respond within 15 seconds".to_string())?
        .map_err(|e| e.to_string())?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .trim()
            .chars()
            .take(300)
            .collect());
    }
    if result.stdout.len() > 8 * 1024 * 1024 {
        return Err("Inventory exceeded the local output limit".into());
    }
    Ok(String::from_utf8_lossy(&result.stdout).into_owned())
}
pub fn parse_inventory(kind: ManagerKind, text: &str) -> Vec<InstalledPackage> {
    if matches!(kind, ManagerKind::Winget) {
        return catalog::parse_winget(text)
            .unwrap_or_default()
            .into_iter()
            .map(|p| InstalledPackage {
                id: format!("winget:{}", p.id),
                name: p.id,
                version: p.version,
                manager: "winget".into(),
            })
            .collect();
    }
    let mut packages = Vec::new();
    for line in text.lines() {
        let fields: Vec<&str> = line.split_whitespace().collect();
        let pair = match kind {
            ManagerKind::Brew if fields.len() >= 2 => Some((fields[0], fields[1])),
            ManagerKind::MacPorts if fields.len() >= 2 && fields[1].starts_with('@') => {
                Some((fields[0], fields[1].trim_start_matches('@')))
            }
            ManagerKind::Apt if fields.len() >= 3 && fields[0] == "installed" => {
                Some((fields[1], fields[2]))
            }
            // WinGet's localized, column-aligned table is intentionally not guessed.
            // Connection is detected; structured inventory is a separate adapter milestone.
            _ => None,
        };
        if let Some((name, version)) = pair {
            packages.push(InstalledPackage {
                id: format!("{}:{}", kind.id(), name),
                name: name.into(),
                version: version.into(),
                manager: kind.id().into(),
            });
        }
    }
    packages
}
async fn scan(kind: ManagerKind) -> (Manager, Vec<InstalledPackage>) {
    let mut manager = Manager {
        id: kind.id().into(),
        name: kind.name().into(),
        available: false,
        version: None,
        package_count: 0,
        error: None,
    };
    let Some(path) = resolve(kind.binary()) else {
        return (manager, vec![]);
    };
    match output(&path, kind.version_args()).await {
        Ok(v) => {
            manager.available = true;
            manager.version = v.lines().next().map(|s| s.chars().take(90).collect());
        }
        Err(e) => {
            manager.error = Some(e);
            return (manager, vec![]);
        }
    }
    if matches!(kind, ManagerKind::Winget) {
        match output(&path, kind.inventory_args()).await {
            Ok(text) => match catalog::parse_winget(&text) {
                Ok(rows) => {
                    let packages: Vec<_> = rows
                        .into_iter()
                        .map(|p| InstalledPackage {
                            id: format!("winget:{}", p.id),
                            name: p.id,
                            version: p.version,
                            manager: "winget".into(),
                        })
                        .collect();
                    manager.package_count = packages.len();
                    return (manager, packages);
                }
                Err(_) => {
                    manager.error =
                        Some("WinGet inventory could not be read in this output language.".into())
                }
            },
            Err(_) => manager.error = Some(
                "WinGet inventory could not be read. Check its source agreements and connection."
                    .into(),
            ),
        }
        return (manager, vec![]);
    }
    let inventory_path = if matches!(kind, ManagerKind::Apt) {
        resolve("dpkg-query")
    } else {
        Some(path)
    };
    let Some(inventory_path) = inventory_path else {
        manager.error = Some("Inventory executable is missing".into());
        return (manager, vec![]);
    };
    match output(&inventory_path, kind.inventory_args()).await {
        Ok(text) => {
            let p = parse_inventory(kind, &text);
            manager.package_count = p.len();
            (manager, p)
        }
        Err(e) => {
            manager.error = Some(e);
            (manager, vec![])
        }
    }
}
pub async fn dashboard() -> Dashboard {
    let mut tasks = Vec::new();
    for kind in kinds(std::env::consts::OS) {
        tasks.push(tokio::spawn(scan(kind)));
    }
    let pip = tokio::spawn(pip::manager());
    let mut managers = Vec::new();
    let mut packages = Vec::new();
    for task in tasks {
        if let Ok((m, p)) = task.await {
            managers.push(m);
            packages.extend(p);
        }
    }
    if let Ok(manager) = pip.await {
        managers.push(manager);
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
pub fn install_plan(manager: &str, package: &str) -> Result<InstallPlan, String> {
    operations::plan(&operations::Request {
        manager: manager.into(),
        package: package.into(),
        action: operations::Action::Install,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parser_keeps_real_versions() {
        assert_eq!(
            parse_inventory(ManagerKind::Brew, "git 2.47.1\njq 1.8.2\n")[0].version,
            "2.47.1"
        );
        assert_eq!(
            parse_inventory(ManagerKind::MacPorts, "git @2.47.1_0 (active)\n")[0].version,
            "2.47.1_0"
        );
        assert_eq!(
            parse_inventory(ManagerKind::Apt, "installed\tgit\t1:2.43.0\n")[0].name,
            "git"
        );
        assert!(parse_inventory(ManagerKind::Apt, "config-files\told-package\t1.0\n").is_empty());
    }
    #[test]
    fn plans_never_execute_or_accept_shell_input() {
        for id in [
            "--help",
            "git; rm -rf /",
            "$(whoami)",
            "",
            "a\nb",
            "a/../escape",
        ] {
            assert!(install_plan("homebrew", id).is_err());
        }
        let plan = install_plan("winget", "Git.Git").unwrap();
        assert_eq!(
            plan.args,
            vec![
                "install",
                "--id",
                "Git.Git",
                "--exact",
                "--disable-interactivity"
            ]
        );
        assert!(plan.executable_enabled);
    }
    #[test]
    fn operating_system_adapters_are_explicit() {
        assert_eq!(kinds("macos").len(), 2);
        assert_eq!(kinds("windows").len(), 1);
        assert!(kinds("unknown").is_empty());
    }
}
