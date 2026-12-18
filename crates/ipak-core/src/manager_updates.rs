//! Updates to manager programs, distinct from updates to their managed packages.
use serde::Serialize;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerUpdate {
    pub manager: String,
    pub current_version: Option<String>,
    pub available_version: Option<String>,
    pub issue: Option<String>,
}
fn version(s: &str) -> Option<Vec<u64>> {
    let token = s
        .split_whitespace()
        .find(|t| {
            t.trim_start_matches('v')
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_digit())
        })?
        .trim_start_matches('v');
    let parts = token
        .split('.')
        .map(str::parse)
        .collect::<Result<Vec<u64>, _>>()
        .ok()?;
    (parts.len() >= 2).then_some(parts)
}
pub async fn check() -> Vec<ManagerUpdate> {
    let dashboard = crate::dashboard().await;
    let catalog = crate::catalog::Catalog::new();
    let updates = catalog.updates().await;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("iPak/0.1")
        .build();
    let mut result = vec![];
    for m in dashboard
        .managers
        .into_iter()
        .filter(|m| m.available && m.id != "pip")
    {
        let mut row = ManagerUpdate {
            manager: m.id.clone(),
            current_version: m.version.clone(),
            available_version: None,
            issue: None,
        };
        if let Some(repo) = match m.id.as_str() {
            "macports" => Some("macports/macports-base"),
            "homebrew" => Some("Homebrew/brew"),
            _ => None,
        } {
            let release = async {
                let c = client
                    .as_ref()
                    .map_err(|_| "Could not connect to the release service.")?;
                let value: serde_json::Value = c
                    .get(format!(
                        "https://api.github.com/repos/{repo}/releases/latest"
                    ))
                    .send()
                    .await
                    .map_err(|_| "Could not check the latest manager release.")?
                    .error_for_status()
                    .map_err(|_| "Release service is unavailable. Try again later.")?
                    .json()
                    .await
                    .map_err(|_| "Release service returned an unreadable response.")?;
                let tag = value["tag_name"]
                    .as_str()
                    .ok_or("No stable manager release was reported.")?;
                let latest = version(tag).ok_or("Release version could not be compared.")?;
                let current = version(m.version.as_deref().unwrap_or(""))
                    .ok_or("Installed manager version could not be compared.")?;
                Ok::<_, &str>((tag.trim_start_matches('v').to_string(), latest > current))
            }
            .await;
            match release {
                Ok((v, true)) => row.available_version = Some(v),
                Ok(_) => (),
                Err(e) => row.issue = Some(e.into()),
            }
        } else {
            let package = if m.id == "apt" {
                "apt"
            } else {
                "Microsoft.AppInstaller"
            };
            if let Some(p) = updates
                .packages
                .iter()
                .find(|p| p.manager == m.id && p.package.eq_ignore_ascii_case(package))
            {
                row.available_version = Some(p.available_version.clone());
            }
            if let Some(i) = updates.issues.iter().find(|i| i.manager == m.id) {
                row.issue = Some(i.message.clone());
            }
        }
        result.push(row);
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn release_versions_are_numeric() {
        assert!(version("v2.10.1") > version("Version: 2.9.9"));
        assert_eq!(version("Homebrew 5.0.1"), Some(vec![5, 0, 1]));
        assert_eq!(version("v3.0.0-rc1"), None);
    }
}
