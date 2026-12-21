use super::runtime::ReadCommand;
use super::{
    installed, mutation, package, strings, Adapter, Capabilities, Context, Metadata, Scope,
    SelfUpdate,
};
use crate::{
    catalog::{Package, Update},
    operations::{Action, Request},
    InstalledPackage, OperationPlan,
};
pub struct Apt;
static META: Metadata = Metadata {
    id: "apt",
    name: "APT",
    binary: "apt",
    platforms: &["linux"],
    install_url: "https://documentation.ubuntu.com/server/how-to/software/package-management/",
    capabilities: Capabilities::SYSTEM,
    scope: Scope::System,
};
const FEATURED: &[&str] = &[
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
];

impl Adapter for Apt {
    fn environment(&self) -> super::EnvironmentPolicy {
        super::EnvironmentPolicy {
            values: &[("DEBIAN_FRONTEND", "noninteractive")],
            ..super::EnvironmentPolicy::default()
        }
    }
    fn metadata(&self) -> &'static Metadata {
        &META
    }
    fn inventory_command(&self, _: Context) -> ReadCommand {
        ReadCommand::new(
            "dpkg-query",
            strings(&[
                "-W",
                "-f=${db:Status-Status}\t${binary:Package}\t${Version}\n",
            ]),
        )
        .inventory()
    }
    fn parse_inventory(&self, text: &str) -> Result<Vec<InstalledPackage>, String> {
        Ok(text
            .lines()
            .filter_map(|line| {
                let fields: Vec<_> = line.split_whitespace().collect();
                if fields.len() >= 3 && fields[0] == "installed" {
                    Some(installed("apt", fields[1], fields[2]))
                } else {
                    None
                }
            })
            .collect())
    }
    fn search_commands(&self, query: &str) -> Vec<ReadCommand> {
        let expression = if query.is_empty() {
            format!("^({})$", FEATURED.join("|"))
        } else {
            regex_literal(query)
        };
        vec![ReadCommand::new(
            "apt-cache",
            strings(&["search", "--names-only", &expression]),
        )]
    }
    fn parse_search(&self, text: &str, _: &str) -> Result<Vec<Package>, String> {
        Ok(text
            .lines()
            .filter_map(|line| {
                line.split_once(" - ")
                    .and_then(|(id, desc)| package("apt", id, desc, None, "Utilities"))
            })
            .collect())
    }
    fn updates_command(&self) -> Option<ReadCommand> {
        Some(ReadCommand::new("apt", strings(&["list", "--upgradable"])))
    }
    fn parse_updates(&self, text: &str) -> Result<Vec<Update>, String> {
        Ok(parse_apt_updates(text))
    }
    fn plan(&self, request: &Request, _: Context) -> Result<OperationPlan, String> {
        let args = match request.action {
            Action::Install => strings(&["-y", "--no-remove", "install", "--", &request.package]),
            Action::Remove => strings(&["-y", "remove", "--", &request.package]),
            Action::Update => strings(&[
                "-y",
                "--no-remove",
                "install",
                "--only-upgrade",
                "--",
                &request.package,
            ]),
            Action::ManagerUpdate => {
                if request.package != "apt" {
                    return Err("Invalid manager update".into());
                }
                strings(&[
                    "-y",
                    "--no-remove",
                    "install",
                    "--only-upgrade",
                    "--",
                    "apt",
                ])
            }
        };
        Ok(mutation("apt-get", args, true))
    }
    fn privileged_executable(&self) -> Option<&'static str> {
        Some("/usr/bin/apt-get")
    }
    fn self_update(&self) -> Option<SelfUpdate> {
        Some(SelfUpdate::Package("apt"))
    }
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
