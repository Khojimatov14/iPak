use super::runtime::ReadCommand;
use super::{
    installed, mutation, package, strings, Adapter, Capabilities, Context, Metadata, Scope,
    SelfUpdate,
};
use crate::validate_package;
use crate::{
    catalog::{Package, Update},
    operations::{Action, Request},
    InstalledPackage, OperationPlan,
};
pub struct MacPorts;
static META: Metadata = Metadata {
    id: "macports",
    name: "MacPorts",
    binary: "port",
    platforms: &["macos"],
    install_url: "https://www.macports.org/install.php",
    capabilities: Capabilities::SYSTEM,
    scope: Scope::System,
};
const FEATURED: &[&str] = &[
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
];

impl Adapter for MacPorts {
    fn metadata(&self) -> &'static Metadata {
        &META
    }
    fn version_args(&self) -> Vec<String> {
        strings(&["version"])
    }
    fn inventory_command(&self, _: Context) -> ReadCommand {
        ReadCommand::new("port", strings(&["-q", "installed", "active"])).inventory()
    }
    fn parse_inventory(&self, text: &str) -> Result<Vec<InstalledPackage>, String> {
        Ok(text
            .lines()
            .filter_map(|line| {
                let fields: Vec<_> = line.split_whitespace().collect();
                if fields.len() >= 2 && fields[1].starts_with('@') {
                    Some(installed(
                        "macports",
                        fields[0],
                        fields[1].trim_start_matches('@'),
                    ))
                } else {
                    None
                }
            })
            .collect())
    }
    fn search_commands(&self, query: &str) -> Vec<ReadCommand> {
        let mut args = strings(&[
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
            args.extend(FEATURED.iter().map(|s| s.to_string()));
        } else {
            args.push(format!("*{query}*"));
        }
        vec![ReadCommand::new("port", args)]
    }
    fn parse_search(&self, text: &str, _: &str) -> Result<Vec<Package>, String> {
        Ok(parse_ports_search(text))
    }
    fn updates_command(&self) -> Option<ReadCommand> {
        Some(ReadCommand::new("port", strings(&["outdated"])))
    }
    fn parse_updates(&self, text: &str) -> Result<Vec<Update>, String> {
        Ok(parse_ports_updates(text))
    }
    fn plan(&self, request: &Request, _: Context) -> Result<OperationPlan, String> {
        let args = if request.action == Action::ManagerUpdate {
            if request.package != "macports" {
                return Err("Invalid manager update".into());
            }
            strings(&["-N", "selfupdate"])
        } else {
            strings(&[
                "-N",
                match request.action {
                    Action::Install => "install",
                    Action::Remove => "uninstall",
                    Action::Update => "upgrade",
                    Action::ManagerUpdate => unreachable!(),
                },
                &request.package,
            ])
        };
        Ok(mutation("port", args, true))
    }
    fn privileged_executable(&self) -> Option<&'static str> {
        Some("/opt/local/bin/port")
    }
    fn self_update(&self) -> Option<SelfUpdate> {
        Some(SelfUpdate::VersionFile { urls: &[
            "https://raw.githubusercontent.com/macports/macports-base/master/config/RELEASE_URL",
            "https://distfiles.macports.org/MacPorts/RELEASE_URL",
            "https://trac.macports.org/export/HEAD/macports-base/config/RELEASE_URL",
        ], parse: parse_release_version })
    }
}
fn parse_ports_search(text: &str) -> Vec<Package> {
    text.lines()
        .filter_map(|line| {
            let fields: Vec<_> = line.splitn(4, '\t').collect();
            if fields.len() != 4 {
                return None;
            }
            package("macports", fields[0], fields[3], Some(fields[1]), fields[2])
        })
        .collect()
}
fn parse_ports_updates(text: &str) -> Vec<Update> {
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

fn parse_release_version(text: &str) -> Option<String> {
    let tag = text
        .trim()
        .strip_prefix("https://github.com/macports/macports-base/releases/tag/v")?;
    let version = semver::Version::parse(tag).ok()?;
    (version.pre.is_empty() && version.build.is_empty()).then(|| version.to_string())
}
#[cfg(test)]
mod release_tests {
    use super::*;
    #[test]
    fn release_file_requires_the_official_stable_release_url() {
        assert_eq!(
            parse_release_version(
                "https://github.com/macports/macports-base/releases/tag/v2.12.7\n"
            ),
            Some("2.12.7".into())
        );
        for invalid in [
            "2.12.7",
            "https://evil.example/releases/tag/v9.0.0",
            "https://github.com/macports/macports-base/releases/tag/v2.13.0-beta1",
            "https://github.com/macports/macports-base/releases/tag/v2.12.7?query",
            "<html>error</html>",
        ] {
            assert!(parse_release_version(invalid).is_none());
        }
    }
}
