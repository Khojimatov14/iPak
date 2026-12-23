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
pub(crate) const NO_APPLICATIONS_FOUND: u32 = 0x8A15_0014;
const EXIT_POLICY: ReadPolicy = ReadPolicy {
    successful_exit_codes: &[],
    empty_exit_codes: &[NO_APPLICATIONS_FOUND],
};
pub struct Winget;
static META: Metadata = Metadata {
    id: "winget",
    name: "WinGet",
    binary: "winget.exe",
    platforms: &["windows"],
    install_url: "https://learn.microsoft.com/en-us/windows/package-manager/winget/",
    capabilities: Capabilities::SYSTEM,
    scope: Scope::System,
};
const FEATURED: &[&str] = &[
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

impl Adapter for Winget {
    fn metadata(&self) -> &'static Metadata {
        &META
    }
    fn inventory_command(&self, context: Context) -> ReadCommand {
        ReadCommand::new(
            "winget.exe",
            if context.store_enabled {
                strings(&["list", "--disable-interactivity"])
            } else {
                strings(&["list", "--source", "winget", "--disable-interactivity"])
            },
        )
        .policy(EXIT_POLICY)
        .inventory()
    }
    fn parse_inventory(&self, text: &str) -> Result<Vec<InstalledPackage>, String> {
        parse_winget(text).map(|rows| {
            rows.into_iter()
                .map(|row| installed("winget", &row.id, &row.version))
                .collect()
        })
    }
    fn search_commands(&self, query: &str) -> Vec<ReadCommand> {
        if query.is_empty() {
            FEATURED
                .iter()
                .map(|id| {
                    ReadCommand::new(
                        "winget.exe",
                        strings(&[
                            "search",
                            "--id",
                            id,
                            "--exact",
                            "--source",
                            "winget",
                            "--disable-interactivity",
                        ]),
                    )
                    .policy(EXIT_POLICY)
                })
                .collect()
        } else {
            vec![ReadCommand::new(
                "winget.exe",
                strings(&[
                    "search",
                    "--query",
                    query,
                    "--source",
                    "winget",
                    "--count",
                    "60",
                    "--disable-interactivity",
                ]),
            )
            .policy(EXIT_POLICY)]
        }
    }
    fn search_batch_size(&self) -> usize {
        4
    }
    fn allow_partial_search(&self) -> bool {
        true
    }
    fn parse_search(&self, text: &str, _: &str) -> Result<Vec<Package>, String> {
        parse_winget(text).map(|rows| {
            rows.into_iter()
                .filter_map(|row| {
                    package(
                        "winget",
                        &row.id,
                        &row.id,
                        Some(&row.version),
                        "Development",
                    )
                    .map(|mut item| {
                        item.name = row.name;
                        item
                    })
                })
                .collect()
        })
    }
    fn updates_command(&self) -> Option<ReadCommand> {
        Some(
            ReadCommand::new(
                "winget.exe",
                strings(&[
                    "list",
                    "--upgrade-available",
                    "--source",
                    "winget",
                    "--disable-interactivity",
                ]),
            )
            .policy(EXIT_POLICY),
        )
    }
    fn parse_updates(&self, text: &str) -> Result<Vec<Update>, String> {
        parse_winget(text).map(|rows| {
            rows.into_iter()
                .filter_map(|row| {
                    row.available.map(|available| Update {
                        manager: "winget".into(),
                        package: row.id,
                        installed_version: row.version,
                        available_version: available,
                    })
                })
                .collect()
        })
    }
    fn plan(&self, request: &Request, context: Context) -> Result<OperationPlan, String> {
        let mut args = if request.action == Action::ManagerUpdate {
            if request.package != "winget" {
                return Err("Invalid manager update".into());
            }
            strings(&[
                "upgrade",
                "--id",
                "Microsoft.AppInstaller",
                "--exact",
                "--source",
                "winget",
                "--disable-interactivity",
            ])
        } else {
            strings(&[
                match request.action {
                    Action::Install => "install",
                    Action::Remove => "uninstall",
                    Action::Update => "upgrade",
                    Action::ManagerUpdate => unreachable!(),
                },
                "--id",
                &request.package,
                "--exact",
                "--disable-interactivity",
            ])
        };
        if !context.store_enabled && !args.iter().any(|arg| arg == "--source") {
            args.extend(strings(&["--source", "winget"]));
        }
        Ok(mutation("winget.exe", args, false))
    }
    fn self_update(&self) -> Option<SelfUpdate> {
        Some(SelfUpdate::Package("Microsoft.AppInstaller"))
    }
}
use crate::validate_package;
#[derive(Debug)]
struct WingetRow {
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
fn parse_winget(text: &str) -> Result<Vec<WingetRow>, String> {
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
    let matched = h.find("Match");
    let version_end = [available, source, matched]
        .into_iter()
        .flatten()
        .min()
        .unwrap_or(usize::MAX);
    if id >= version {
        return Err("Invalid WinGet columns".into());
    }
    let mut rows = vec![];
    let mut data_rows = 0;
    for line in lines.iter().skip(header + 2) {
        if line.is_empty() {
            continue;
        }
        if line.starts_with("<additional entries") {
            continue;
        }
        data_rows += 1;
        let key = column(line, id, version);
        if validate_package(&key).is_err() {
            continue;
        }
        let name = column(line, 0, id);
        let v = column(line, version, version_end);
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
    if rows.is_empty() && data_rows > 0 {
        return Err("WinGet returned no readable package rows".into());
    }
    Ok(rows)
}
