use super::runtime::{ReadCommand, ReadPolicy};
use super::{
    installed, mutation, package, strings, Adapter, Capabilities, Context, Metadata, Scope,
    SelfUpdate,
};
use crate::{
    catalog::{Package, Update},
    operations::{Action, Request},
    InstalledPackage, OperationPlan,
};
pub struct Homebrew;
static META: Metadata = Metadata {
    id: "homebrew",
    name: "Homebrew",
    binary: "brew",
    platforms: &["macos"],
    install_url: "https://brew.sh/",
    capabilities: Capabilities::SYSTEM,
    scope: Scope::System,
};
const FEATURED: &[&str] = &[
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
];

impl Adapter for Homebrew {
    fn environment(&self) -> super::EnvironmentPolicy {
        super::EnvironmentPolicy {
            values: &[
                ("HOMEBREW_NO_AUTO_UPDATE", "1"),
                ("HOMEBREW_NO_INSTALL_CLEANUP", "1"),
            ],
            ..super::EnvironmentPolicy::default()
        }
    }
    fn metadata(&self) -> &'static Metadata {
        &META
    }
    fn inventory_command(&self, _: Context) -> ReadCommand {
        ReadCommand::new("brew", strings(&["list", "--formula", "--versions"])).inventory()
    }
    fn parse_inventory(&self, text: &str) -> Result<Vec<InstalledPackage>, String> {
        Ok(text
            .lines()
            .filter_map(|line| {
                let mut fields = line.split_whitespace();
                Some(installed("homebrew", fields.next()?, fields.next()?))
            })
            .collect())
    }
    fn search_commands(&self, query: &str) -> Vec<ReadCommand> {
        let args = if query.is_empty() {
            let mut args = strings(&["info", "--json=v2", "--formula"]);
            args.extend(FEATURED.iter().map(|s| s.to_string()));
            args
        } else {
            strings(&["search", "--formula", "--desc", "--", query])
        };
        vec![ReadCommand::new("brew", args)]
    }
    fn parse_search(&self, text: &str, query: &str) -> Result<Vec<Package>, String> {
        if query.is_empty() {
            parse_brew_info(text)
        } else {
            Ok(text
                .lines()
                .filter_map(|line| {
                    line.split_once(": ").and_then(|(id, desc)| {
                        package("homebrew", id.trim(), desc, None, "Development")
                    })
                })
                .collect())
        }
    }
    fn updates_command(&self) -> Option<ReadCommand> {
        Some(
            ReadCommand::new("brew", strings(&["outdated", "--formula", "--json=v2"])).policy(
                ReadPolicy {
                    successful_exit_codes: &[1],
                    ..ReadPolicy::default()
                },
            ),
        )
    }
    fn parse_updates(&self, text: &str) -> Result<Vec<Update>, String> {
        let value: serde_json::Value =
            serde_json::from_str(text).map_err(|_| "Unrecognized Homebrew updates")?;
        let rows = value["formulae"]
            .as_array()
            .ok_or("Unrecognized Homebrew updates")?;
        Ok(rows
            .iter()
            .filter_map(|row| {
                Some(Update {
                    manager: "homebrew".into(),
                    package: row["name"].as_str()?.into(),
                    installed_version: row["installed_versions"][0].as_str()?.into(),
                    available_version: row["current_version"].as_str()?.into(),
                })
            })
            .collect())
    }
    fn plan(&self, request: &Request, _: Context) -> Result<OperationPlan, String> {
        let args = if request.action == Action::ManagerUpdate {
            if request.package != "homebrew" {
                return Err("Invalid manager update".into());
            }
            strings(&["update"])
        } else {
            strings(&[
                match request.action {
                    Action::Install => "install",
                    Action::Remove => "uninstall",
                    Action::Update => "upgrade",
                    Action::ManagerUpdate => unreachable!(),
                },
                "--formula",
                "--",
                &request.package,
            ])
        };
        Ok(mutation("brew", args, false))
    }
    fn self_update(&self) -> Option<SelfUpdate> {
        Some(SelfUpdate::GitHub("Homebrew/brew"))
    }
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
                "homebrew",
                v["name"].as_str()?,
                v["desc"].as_str().unwrap_or("Homebrew formula"),
                v["versions"]["stable"].as_str(),
                "Development",
            )
        })
        .collect())
}
