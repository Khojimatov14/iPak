//! Manager self-updates: typed outcomes, official feeds and no console text over IPC.
use crate::managers::{
    self,
    runtime::{ReadCommand, ReadOutput, ReadRunner, NATIVE},
    Adapter, AdapterFuture, SelfUpdate,
};
use serde::Serialize;
use std::time::Duration;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckIssue {
    Network,
    TimedOut,
    RateLimited,
    ServiceUnavailable,
    InvalidRelease,
    InstalledVersion,
    PackageCheck,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerUpdate {
    pub manager: String,
    pub current_version: Option<String>,
    pub available_version: Option<String>,
    pub issue: Option<CheckIssue>,
}
trait ReleaseReader: Sync {
    fn read<'a>(&'a self, url: &'a str) -> AdapterFuture<'a, Result<String, CheckIssue>>;
}
struct HttpReader(Result<reqwest::Client, reqwest::Error>);
impl HttpReader {
    fn new() -> Self {
        Self(
            reqwest::Client::builder()
                .https_only(true)
                .connect_timeout(Duration::from_secs(5))
                .timeout(Duration::from_secs(8))
                .user_agent(concat!("iPak/", env!("CARGO_PKG_VERSION")))
                .build(),
        )
    }
}
fn http_issue(status: u16, remaining: Option<&str>) -> CheckIssue {
    if status == 429 || (status == 403 && remaining == Some("0")) {
        CheckIssue::RateLimited
    } else {
        CheckIssue::ServiceUnavailable
    }
}
fn network_issue(error: reqwest::Error) -> CheckIssue {
    if error.is_timeout() {
        CheckIssue::TimedOut
    } else {
        CheckIssue::Network
    }
}
impl ReleaseReader for HttpReader {
    fn read<'a>(&'a self, url: &'a str) -> AdapterFuture<'a, Result<String, CheckIssue>> {
        Box::pin(async move {
            let client = self.0.as_ref().map_err(|_| CheckIssue::Network)?;
            let mut response = client.get(url).send().await.map_err(network_issue)?;
            if !response.status().is_success() {
                return Err(http_issue(
                    response.status().as_u16(),
                    response
                        .headers()
                        .get("x-ratelimit-remaining")
                        .and_then(|v| v.to_str().ok()),
                ));
            }
            const LIMIT: usize = 64 * 1024;
            if response
                .content_length()
                .is_some_and(|size| size > LIMIT as u64)
            {
                return Err(CheckIssue::InvalidRelease);
            }
            let mut bytes = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(network_issue)? {
                if bytes.len() + chunk.len() > LIMIT {
                    return Err(CheckIssue::InvalidRelease);
                }
                bytes.extend_from_slice(&chunk);
            }
            String::from_utf8(bytes).map_err(|_| CheckIssue::InvalidRelease)
        })
    }
}
fn version(text: &str) -> Option<semver::Version> {
    let token = text.split_whitespace().find(|token| {
        token
            .trim_start_matches('v')
            .starts_with(|c: char| c.is_ascii_digit())
    })?;
    semver::Version::parse(token.trim_start_matches('v')).ok()
}
fn stable_version(tag: &str) -> Result<semver::Version, CheckIssue> {
    let value = semver::Version::parse(tag.trim_start_matches('v'))
        .map_err(|_| CheckIssue::InvalidRelease)?;
    if !value.pre.is_empty() {
        return Err(CheckIssue::InvalidRelease);
    }
    Ok(value)
}
async fn latest(
    source: SelfUpdate,
    reader: &dyn ReleaseReader,
) -> Result<semver::Version, CheckIssue> {
    match source {
        SelfUpdate::GitHub(repo) => {
            let body = reader
                .read(&format!(
                    "https://api.github.com/repos/{repo}/releases/latest"
                ))
                .await?;
            let value: serde_json::Value =
                serde_json::from_str(&body).map_err(|_| CheckIssue::InvalidRelease)?;
            if value.get("draft").and_then(|v| v.as_bool()) == Some(true)
                || value.get("prerelease").and_then(|v| v.as_bool()) == Some(true)
            {
                return Err(CheckIssue::InvalidRelease);
            }
            stable_version(
                value["tag_name"]
                    .as_str()
                    .ok_or(CheckIssue::InvalidRelease)?,
            )
        }
        SelfUpdate::VersionFile { urls, parse } => {
            let mut issue = CheckIssue::InvalidRelease;
            for url in urls {
                match reader
                    .read(url)
                    .await
                    .and_then(|body| parse(&body).ok_or(CheckIssue::InvalidRelease))
                    .and_then(|tag| stable_version(&tag))
                {
                    Ok(value) => return Ok(value),
                    Err(error) => issue = error,
                }
            }
            Err(issue)
        }
        SelfUpdate::Package(_) => Err(CheckIssue::PackageCheck),
    }
}
async fn check_adapter(
    adapter: &dyn Adapter,
    runner: &dyn ReadRunner,
    reader: &dyn ReleaseReader,
) -> Option<ManagerUpdate> {
    let metadata = adapter.metadata();
    if !metadata.capabilities.self_update || runner.resolve(metadata.binary).is_none() {
        return None;
    }
    let source = adapter.self_update()?;
    let mut row = ManagerUpdate {
        manager: metadata.id.into(),
        current_version: None,
        available_version: None,
        issue: None,
    };
    let command = ReadCommand::new(metadata.binary, adapter.version_args())
        .inventory()
        .environment(adapter.environment());
    let current = match runner.read(&command).await {
        Ok(ReadOutput::Text(text)) => text
            .lines()
            .next()
            .map(|line| line.chars().take(90).collect::<String>()),
        _ => None,
    };
    row.current_version = current.clone();
    let Some(current) = current else {
        row.issue = Some(CheckIssue::InstalledVersion);
        return Some(row);
    };
    let result = if let SelfUpdate::Package(package) = source {
        managers::updates(adapter, runner)
            .await
            .map(|updates| {
                updates
                    .into_iter()
                    .find(|candidate| candidate.package.eq_ignore_ascii_case(package))
                    .map(|candidate| candidate.available_version)
            })
            .map_err(|_| CheckIssue::PackageCheck)
    } else {
        match version(&current) {
            Some(installed) => latest(source, reader)
                .await
                .map(|latest| (latest > installed).then(|| latest.to_string())),
            None => Err(CheckIssue::InstalledVersion),
        }
    };
    match result {
        Ok(value) => row.available_version = value,
        Err(issue) => row.issue = Some(issue),
    }
    Some(row)
}
pub async fn check() -> Vec<ManagerUpdate> {
    let reader = HttpReader::new();
    // A self-version check does not rescan all installed packages/outdated catalogs.
    let jobs = managers::for_os(std::env::consts::OS)
        .map(|adapter| check_adapter(adapter, &NATIVE, &reader));
    futures_util::future::join_all(jobs)
        .await
        .into_iter()
        .flatten()
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{collections::HashMap, path::PathBuf, sync::Mutex};
    struct Versions;
    impl ReadRunner for Versions {
        fn resolve(&self, binary: &str) -> Option<PathBuf> {
            Some(PathBuf::from(binary))
        }
        fn read<'a>(
            &'a self,
            command: &'a ReadCommand,
        ) -> AdapterFuture<'a, Result<ReadOutput, String>> {
            Box::pin(async move {
                assert_eq!(command.args, ["version"]);
                Ok(ReadOutput::Text("Version: 2.12.7\n".into()))
            })
        }
    }
    #[derive(Default)]
    struct Releases {
        responses: HashMap<String, Result<String, CheckIssue>>,
        calls: Mutex<Vec<String>>,
    }
    impl ReleaseReader for Releases {
        fn read<'a>(&'a self, url: &'a str) -> AdapterFuture<'a, Result<String, CheckIssue>> {
            Box::pin(async move {
                self.calls.lock().unwrap().push(url.into());
                self.responses
                    .get(url)
                    .cloned()
                    .unwrap_or(Err(CheckIssue::ServiceUnavailable))
            })
        }
    }
    fn source() -> SelfUpdate {
        managers::by_id("macports").unwrap().self_update().unwrap()
    }
    fn urls() -> &'static [&'static str] {
        match source() {
            SelfUpdate::VersionFile { urls, .. } => urls,
            _ => panic!("MacPorts must not depend on the GitHub API"),
        }
    }
    #[test]
    fn versions_and_http_failures_are_classified_without_console_text() {
        assert!(version("v2.10.1") > version("Version: 2.9.9"));
        assert_eq!(version("Homebrew 5.0.1").unwrap().to_string(), "5.0.1");
        assert_eq!(http_issue(403, Some("0")), CheckIssue::RateLimited);
        assert_eq!(http_issue(429, None), CheckIssue::RateLimited);
        assert_eq!(http_issue(403, Some("60")), CheckIssue::ServiceUnavailable);
        assert_eq!(
            serde_json::to_string(&CheckIssue::RateLimited).unwrap(),
            "\"rateLimited\""
        );
        assert!(stable_version("v3.0.0-rc1").is_err());
    }
    #[tokio::test]
    async fn macports_checks_the_official_stable_manifest_without_inventory_or_github_api() {
        let mut releases = Releases::default();
        releases.responses.insert(
            urls()[0].into(),
            Ok("https://github.com/macports/macports-base/releases/tag/v2.12.7\n".into()),
        );
        let row = check_adapter(managers::by_id("macports").unwrap(), &Versions, &releases)
            .await
            .unwrap();
        assert_eq!(row.current_version.as_deref(), Some("Version: 2.12.7"));
        assert!(row.issue.is_none());
        assert!(row.available_version.is_none());
        assert_eq!(*releases.calls.lock().unwrap(), [urls()[0]]);
        releases.responses.insert(
            urls()[0].into(),
            Ok("https://github.com/macports/macports-base/releases/tag/v2.12.8\n".into()),
        );
        let row = check_adapter(managers::by_id("macports").unwrap(), &Versions, &releases)
            .await
            .unwrap();
        assert_eq!(row.available_version.as_deref(), Some("2.12.8"));
    }
    #[tokio::test]
    async fn failed_or_invalid_primary_uses_an_official_mirror_and_never_offers_a_beta() {
        let mut releases = Releases::default();
        releases
            .responses
            .insert(urls()[0].into(), Err(CheckIssue::RateLimited));
        releases.responses.insert(
            urls()[1].into(),
            Ok("https://github.com/macports/macports-base/releases/tag/v2.12.8\n".into()),
        );
        assert_eq!(
            latest(source(), &releases).await.unwrap().to_string(),
            "2.12.8"
        );
        releases.responses.insert(
            urls()[0].into(),
            Ok("https://github.com/macports/macports-base/releases/tag/v2.13.0-beta1".into()),
        );
        assert_eq!(
            latest(source(), &releases).await.unwrap().to_string(),
            "2.12.8"
        );
        releases.responses.clear();
        let row = check_adapter(managers::by_id("macports").unwrap(), &Versions, &releases)
            .await
            .unwrap();
        assert_eq!(row.issue, Some(CheckIssue::ServiceUnavailable));
        assert!(row.available_version.is_none());
    }
    #[tokio::test]
    async fn github_rate_limits_are_safe_issue_codes_not_response_bodies() {
        let mut releases = Releases::default();
        releases.responses.insert(
            "https://api.github.com/repos/Homebrew/brew/releases/latest".into(),
            Err(CheckIssue::RateLimited),
        );
        assert_eq!(
            latest(SelfUpdate::GitHub("Homebrew/brew"), &releases)
                .await
                .unwrap_err(),
            CheckIssue::RateLimited
        );
        let endpoint = "https://api.github.com/repos/Homebrew/brew/releases/latest";
        releases.responses.insert(
            endpoint.into(),
            Ok(r#"{"tag_name":"v5.0.1","draft":false,"prerelease":false}"#.into()),
        );
        assert_eq!(
            latest(SelfUpdate::GitHub("Homebrew/brew"), &releases)
                .await
                .unwrap()
                .to_string(),
            "5.0.1"
        );
        for body in [
            r#"{"tag_name":"v5.1.0-beta.1","prerelease":true}"#,
            r#"{"tag_name":"v5.1.0","draft":true}"#,
            r#"{"message":"raw HTTP error"}"#,
        ] {
            releases.responses.insert(endpoint.into(), Ok(body.into()));
            assert_eq!(
                latest(SelfUpdate::GitHub("Homebrew/brew"), &releases)
                    .await
                    .unwrap_err(),
                CheckIssue::InvalidRelease
            );
        }
    }
    #[tokio::test]
    #[ignore = "read-only network check against official MacPorts release mirrors"]
    async fn live_macports_stable_release_feed() {
        let value = latest(source(), &HttpReader::new()).await.unwrap();
        assert!(value.pre.is_empty());
        let row = check_adapter(
            managers::by_id("macports").unwrap(),
            &NATIVE,
            &HttpReader::new(),
        )
        .await
        .unwrap();
        assert!(row.issue.is_none(), "{:?}", row.issue);
        assert!(row.current_version.is_some());
    }
}
