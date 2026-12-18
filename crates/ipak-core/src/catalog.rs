//! Read-only manager catalog and update adapters. Native identifiers remain qualified.
use crate::{kinds, resolve, validate_package, ManagerKind};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::Path,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::{process::Command, sync::Semaphore, time::timeout};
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
            && !kinds(std::env::consts::OS)
                .iter()
                .any(|k| k.id() == manager)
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
        for kind in kinds(std::env::consts::OS) {
            if (manager.is_empty() || kind.id() == manager) && resolve(kind.binary()).is_some() {
                let q = query.clone();
                tasks.push((
                    kind,
                    tokio::spawn(async move { search_kind(kind, &q).await }),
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
                _ => report.issues.push(Issue { manager: kind.id().into(), message: format!("{} catalog could not be searched. Try again after checking the manager connection.", kind.name()) }),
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
        for kind in kinds(std::env::consts::OS) {
            if resolve(kind.binary()).is_some() {
                tasks.push((kind, tokio::spawn(async move { updates_kind(kind).await })));
            }
        }
        let mut report = UpdateReport::default();
        for (kind, task) in tasks {
            match task.await {
                Ok(Ok(items)) => {
                    report.checked_managers.push(kind.id().into());
                    report.packages.extend(items);
                }
                _ => report.issues.push(Issue {
                    manager: kind.id().into(),
                    message: format!(
                        "Updates for {} could not be checked. Try again.",
                        kind.name()
                    ),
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
fn package(
    kind: ManagerKind,
    id: &str,
    description: &str,
    version: Option<&str>,
    category: &str,
) -> Option<Package> {
    validate_package(id).ok()?;
    Some(Package {
        id: format!("{}:{id}", kind.id()),
        package: id.into(),
        name: id.into(),
        manager: kind.id().into(),
        description: description.chars().take(320).collect(),
        version: version.filter(|v| !v.is_empty()).map(String::from),
        category: category.into(),
    })
}
async fn read(path: &Path, args: &[String]) -> Result<String, String> {
    use tokio::io::AsyncReadExt;
    let mut child = Command::new(path)
        .args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .env("LC_ALL", "C")
        .env("NO_COLOR", "1")
        .env("TERM", "dumb")
        .env("HOMEBREW_NO_AUTO_UPDATE", "1")
        .spawn()
        .map_err(|_| "Manager did not start")?;
    let mut stdout = child.stdout.take().unwrap();
    let result = timeout(Duration::from_secs(25), async {
        let mut bytes = vec![];
        (&mut stdout)
            .take(8 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .await
            .map_err(|_| "Could not read manager output")?;
        if bytes.len() > 8 * 1024 * 1024 {
            return Err("Catalog response exceeded its limit");
        }
        let status = child.wait().await.map_err(|_| "Manager did not exit")?;
        if !status.success()
            && !(status.code() == Some(1)
                && args.first().is_some_and(|a| a == "outdated")
                && args.iter().any(|a| a == "--json=v2"))
        {
            return Err("Manager returned an error");
        }
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    })
    .await
    .map_err(|_| "Manager search timed out")?;
    if result.is_err() {
        let _ = child.kill().await;
    }
    result.map_err(String::from)
}
fn strings(values: &[&str]) -> Vec<String> {
    values.iter().map(|s| s.to_string()).collect()
}
fn regex_literal(query: &str) -> String {
    query
        .chars()
        .flat_map(|c| {
            if ".+*?[](){}^$|\\".contains(c) {
                vec!['\\', c]
            } else {
                vec![c]
            }
        })
        .collect()
}
async fn search_kind(kind: ManagerKind, query: &str) -> Result<Vec<Package>, String> {
    let path = resolve(if matches!(kind, ManagerKind::Apt) {
        "apt-cache"
    } else {
        kind.binary()
    })
    .ok_or("Manager not found")?;
    let featured = match kind {
        ManagerKind::MacPorts => vec![
            "git",
            "jq",
            "ripgrep",
            "curl",
            "python314",
            "nodejs24",
            "postgresql18",
            "redis",
            "go",
            "rust",
            "tree",
            "wget",
            "htop",
            "tmux",
            "neovim",
            "ffmpeg",
            "sqlite3",
            "cmake",
            "ninja",
            "pkgconfig",
            "openssl3",
            "zip",
            "unzip",
            "rsync",
            "fzf",
            "fd",
            "bat",
            "eza",
            "starship",
            "yq",
            "ImageMagick7",
            "pandoc",
            "gh",
            "zsh",
            "fish",
            "autoconf",
            "automake",
            "libtool",
            "xz",
            "zstd",
            "gnupg2",
            "ncdu",
        ],
        ManagerKind::Brew => vec![
            "git",
            "jq",
            "ripgrep",
            "curl",
            "python",
            "node",
            "postgresql@18",
            "redis",
            "go",
            "rust",
            "tree",
            "wget",
            "htop",
            "tmux",
            "neovim",
            "ffmpeg",
            "sqlite",
            "cmake",
            "ninja",
            "pkgconf",
            "openssl@3",
            "zip",
            "unzip",
            "rsync",
            "fzf",
            "fd",
            "bat",
            "eza",
            "starship",
            "yq",
            "imagemagick",
            "pandoc",
            "gh",
            "zsh",
            "fish",
            "autoconf",
            "automake",
            "libtool",
            "xz",
            "zstd",
            "gnupg",
            "ncdu",
        ],
        ManagerKind::Apt => vec![
            "git",
            "jq",
            "ripgrep",
            "curl",
            "python3",
            "nodejs",
            "postgresql",
            "redis-server",
            "golang",
            "rustc",
            "tree",
            "wget",
            "htop",
            "tmux",
            "neovim",
            "ffmpeg",
            "sqlite3",
            "cmake",
            "ninja-build",
            "pkg-config",
            "openssl",
            "zip",
            "unzip",
            "rsync",
            "fzf",
            "fd-find",
            "bat",
            "eza",
            "yq",
            "imagemagick",
            "pandoc",
            "gh",
            "zsh",
            "fish",
            "autoconf",
            "automake",
            "libtool",
            "xz-utils",
            "zstd",
            "gnupg",
            "ncdu",
            "build-essential",
        ],
        ManagerKind::Winget => vec![],
    };
    if matches!(kind, ManagerKind::Winget) && query.is_empty() {
        let ids = [
            "Git.Git",
            "OpenJS.NodeJS.LTS",
            "Python.Python.3.14",
            "Microsoft.VisualStudioCode",
            "Docker.DockerDesktop",
            "Rustlang.Rustup",
            "GoLang.Go",
            "7zip.7zip",
            "VideoLAN.VLC",
            "Mozilla.Firefox",
            "Google.Chrome",
            "Microsoft.PowerToys",
            "Microsoft.WindowsTerminal",
            "Neovim.Neovim",
            "jqlang.jq",
            "BurntSushi.ripgrep.MSVC",
            "sharkdp.fd",
            "sharkdp.bat",
            "junegunn.fzf",
            "Starship.Starship",
            "Gyan.FFmpeg",
            "Kitware.CMake",
            "Ninja-build.Ninja",
            "GitHub.cli",
        ];
        let mut packages = vec![];
        let mut successful = 0;
        for chunk in ids.chunks(4) {
            let mut jobs = vec![];
            for id in chunk {
                let path = path.clone();
                let id = id.to_string();
                jobs.push(tokio::spawn(async move {
                    let args = strings(&[
                        "search",
                        "--id",
                        &id,
                        "--exact",
                        "--source",
                        "winget",
                        "--disable-interactivity",
                    ]);
                    let text = read(&path, &args).await?;
                    parse_winget(&text)
                }));
            }
            for job in jobs {
                if let Ok(Ok(rows)) = job.await {
                    successful += 1;
                    packages.extend(rows.into_iter().filter_map(|row| {
                        package(kind, &row.id, &row.name, Some(&row.version), "Development")
                    }));
                }
            }
        }
        if successful == 0 {
            return Err("Popular packages could not be read from WinGet.".into());
        }
        return Ok(packages);
    }
    let args = match kind {
        ManagerKind::MacPorts => {
            let mut a = strings(&[
                "search",
                "--name",
                "--line",
                if query.is_empty() {
                    "--exact"
                } else {
                    "--glob"
                },
            ]);
            if query.is_empty() {
                a.extend(featured.into_iter().map(String::from));
            } else {
                a.push(format!("*{query}*"));
            }
            a
        }
        ManagerKind::Brew => {
            if query.is_empty() {
                let mut a = strings(&["info", "--json=v2", "--formula"]);
                a.extend(featured.into_iter().map(String::from));
                a
            } else {
                strings(&["search", "--formula", "--desc", "--", query])
            }
        }
        ManagerKind::Apt => {
            if query.is_empty() {
                strings(&[
                    "search",
                    "--names-only",
                    &format!("^({})$", featured.join("|")),
                ])
            } else {
                strings(&["search", "--names-only", &regex_literal(query)])
            }
        }
        ManagerKind::Winget => strings(&[
            "search",
            "--query",
            if query.is_empty() { "Microsoft" } else { query },
            "--source",
            "winget",
            "--count",
            "60",
            "--disable-interactivity",
        ]),
    };
    let text = read(&path, &args).await?;
    match kind {
        ManagerKind::MacPorts => Ok(parse_ports_search(&text)),
        ManagerKind::Brew => {
            if query.is_empty() {
                parse_brew_info(&text)
            } else {
                Ok(text
                    .lines()
                    .filter_map(|line| {
                        line.split_once(": ").and_then(|(id, desc)| {
                            package(kind, id.trim(), desc, None, "Development")
                        })
                    })
                    .collect())
            }
        }
        ManagerKind::Apt => Ok(text
            .lines()
            .filter_map(|line| {
                line.split_once(" - ")
                    .and_then(|(id, desc)| package(kind, id, desc, None, "Utilities"))
            })
            .collect()),
        ManagerKind::Winget => parse_winget(&text).map(|rows| {
            rows.into_iter()
                .filter_map(|r| package(kind, &r.id, &r.name, Some(&r.version), "Development"))
                .collect()
        }),
    }
}
pub fn parse_ports_search(text: &str) -> Vec<Package> {
    text.lines()
        .filter_map(|line| {
            let fields: Vec<_> = line.splitn(4, '\t').collect();
            if fields.len() != 4 {
                return None;
            }
            package(
                ManagerKind::MacPorts,
                fields[0],
                fields[3],
                Some(fields[1]),
                fields[2],
            )
        })
        .collect()
}
fn parse_brew_info(text: &str) -> Result<Vec<Package>, String> {
    let json: serde_json::Value =
        serde_json::from_str(text).map_err(|_| "Unrecognized Homebrew catalog")?;
    let list = json["formulae"]
        .as_array()
        .ok_or("Unrecognized Homebrew catalog")?;
    Ok(list
        .iter()
        .filter_map(|v| {
            package(
                ManagerKind::Brew,
                v["name"].as_str()?,
                v["desc"].as_str().unwrap_or("Homebrew formula"),
                v["versions"]["stable"].as_str(),
                "Development",
            )
        })
        .collect())
}
async fn updates_kind(kind: ManagerKind) -> Result<Vec<Update>, String> {
    let path = resolve(kind.binary()).ok_or("Manager not found")?;
    let args = match kind {
        ManagerKind::MacPorts => strings(&["outdated"]),
        ManagerKind::Brew => strings(&["outdated", "--formula", "--json=v2"]),
        ManagerKind::Apt => strings(&["list", "--upgradable"]),
        ManagerKind::Winget => strings(&[
            "list",
            "--upgrade-available",
            "--source",
            "winget",
            "--disable-interactivity",
        ]),
    };
    let text = read(&path, &args).await?;
    match kind {
        ManagerKind::MacPorts => Ok(parse_ports_updates(&text)),
        ManagerKind::Brew => {
            let v: serde_json::Value =
                serde_json::from_str(&text).map_err(|_| "Unrecognized Homebrew updates")?;
            let rows = v["formulae"]
                .as_array()
                .ok_or("Unrecognized Homebrew updates")?;
            Ok(rows
                .iter()
                .filter_map(|r| {
                    Some(Update {
                        manager: kind.id().into(),
                        package: r["name"].as_str()?.into(),
                        installed_version: r["installed_versions"][0].as_str()?.into(),
                        available_version: r["current_version"].as_str()?.into(),
                    })
                })
                .collect())
        }
        ManagerKind::Apt => Ok(parse_apt_updates(&text)),
        ManagerKind::Winget => parse_winget(&text).map(|rows| {
            rows.into_iter()
                .filter_map(|r| {
                    r.available.map(|v| Update {
                        manager: kind.id().into(),
                        package: r.id,
                        installed_version: r.version,
                        available_version: v,
                    })
                })
                .collect()
        }),
    }
}
pub fn parse_ports_updates(text: &str) -> Vec<Update> {
    text.lines()
        .filter_map(|l| {
            let f: Vec<_> = l.split_whitespace().collect();
            if f.len() < 4 || f[2] != "<" || validate_package(f[0]).is_err() {
                return None;
            }
            Some(Update {
                manager: "macports".into(),
                package: f[0].into(),
                installed_version: f[1].into(),
                available_version: f[3].into(),
            })
        })
        .collect()
}
fn parse_apt_updates(text: &str) -> Vec<Update> {
    text.lines()
        .filter_map(|l| {
            let f: Vec<_> = l.split_whitespace().collect();
            let (name, _) = f.first()?.split_once('/')?;
            if f.len() < 6 || !l.contains("[upgradable from:") {
                return None;
            }
            let old = l
                .split("[upgradable from:")
                .nth(1)?
                .trim()
                .trim_end_matches(']');
            Some(Update {
                manager: "apt".into(),
                package: if f[2] == "all" {
                    name.into()
                } else {
                    format!("{name}:{}", f[2])
                },
                installed_version: old.into(),
                available_version: f[1].into(),
            })
        })
        .collect()
}
#[derive(Debug)]
pub struct WingetRow {
    pub id: String,
    pub name: String,
    pub version: String,
    pub available: Option<String>,
}
fn column(line: &str, start: usize, end: usize) -> String {
    use unicode_width::UnicodeWidthChar;
    let mut cell = 0;
    line.chars()
        .filter(|c| {
            let width = c.width().unwrap_or(0);
            let inside = cell >= start && cell < end;
            cell += width;
            inside
        })
        .collect::<String>()
        .trim()
        .into()
}
pub fn parse_winget(text: &str) -> Result<Vec<WingetRow>, String> {
    let lines: Vec<_> = text.lines().map(|l| l.trim_end_matches('\r')).collect();
    let header = lines
        .iter()
        .position(|l| l.starts_with("Name") && l.contains("Id") && l.contains("Version"))
        .ok_or("WinGet output locale or format is not supported")?;
    let h = lines[header];
    let id = h.find("Id").unwrap();
    let version = h.find("Version").unwrap();
    let available = h.find("Available");
    let source = h.find("Source");
    if id >= version {
        return Err("Invalid WinGet columns".into());
    }
    let mut rows = vec![];
    for line in lines.iter().skip(header + 2) {
        if line.is_empty() {
            continue;
        }
        let key = column(line, id, version);
        if validate_package(&key).is_err() {
            continue;
        }
        let name = column(line, 0, id);
        let v = column(line, version, available.or(source).unwrap_or(usize::MAX));
        if v.is_empty() || v.contains(' ') {
            continue;
        }
        let new = available
            .map(|start| column(line, start, source.unwrap_or(usize::MAX)))
            .filter(|v| !v.is_empty() && v != "Unknown");
        rows.push(WingetRow {
            id: key,
            name,
            version: v,
            available: new,
        });
    }
    Ok(rows)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ports_real_tsv_preserves_identifiers_and_descriptions() {
        let p = parse_ports_search(
            "jq\t1.8.2\tsysutils\tJSON processor\nR-jqr\t1.3.5\tR science\tR client\nnoise\n",
        );
        assert_eq!(p.len(), 2);
        assert_eq!(p[1].id, "macports:R-jqr");
        assert_eq!(p[0].version.as_deref(), Some("1.8.2"));
    }
    #[test]
    fn update_parsers_use_manager_reported_versions() {
        let u = parse_ports_updates("The following ports are outdated:\njq 1.7.1_0 < 1.8.2_0\n");
        assert_eq!(u[0].available_version, "1.8.2_0");
        let a = parse_apt_updates("Listing...\nlibfoo/stable 2.1 amd64 [upgradable from: 2.0]\n");
        assert_eq!(a[0].package, "libfoo:amd64");
        assert_eq!(a[0].installed_version, "2.0");
        assert!(parse_ports_updates("No installed ports are outdated.").is_empty());
    }
    #[test]
    fn unsafe_or_expensive_search_patterns_are_rejected() {
        for q in ["a", "--help", ".*", "$(id)", "a\nb", &"a".repeat(81)] {
            assert!(validate_query(q).is_err());
        }
        assert!(validate_query("python3.14").is_ok());
        assert_eq!(regex_literal("c++"), "c\\+\\+");
    }
    #[test]
    fn structured_brew_data_is_required() {
        assert!(parse_brew_info("error").is_err());
        let p = parse_brew_info(
            r#"{"formulae":[{"name":"jq","desc":"JSON","versions":{"stable":"1.8.2"}}]}"#,
        )
        .unwrap();
        assert_eq!(p[0].package, "jq");
    }
    #[test]
    fn winget_columns_require_a_known_header_and_exact_ids() {
        let text="Name            Id                    Version  Available  Source\n----------------------------------------------------------------\nGit             Git.Git               2.0      2.1        winget\n";
        let r = parse_winget(text).unwrap();
        assert_eq!(r[0].id, "Git.Git");
        assert_eq!(r[0].available.as_deref(), Some("2.1"));
        assert!(parse_winget("unrecognized localized output").is_err());
    }
    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[ignore = "requires an installed MacPorts catalog; read-only integration"]
    async fn live_macports_catalog_search_and_updates() {
        assert!(resolve("port").is_some());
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
        let updates = service.updates().await;
        assert!(updates.checked_managers.contains(&"macports".into()));
    }
}
