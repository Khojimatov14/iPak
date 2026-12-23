use super::*;
#[test]
fn registry_is_unique_and_platforms_are_explicit() {
    let mut ids = std::collections::HashSet::new();
    for adapter in all() {
        let metadata = adapter.metadata();
        assert!(ids.insert(metadata.id));
        assert!(metadata.install_url.starts_with("https://"));
    }
    assert_eq!(
        for_os("macos").map(|a| a.metadata().id).collect::<Vec<_>>(),
        ["homebrew", "macports", "pip"]
    );
    assert_eq!(
        for_os("windows")
            .map(|a| a.metadata().id)
            .collect::<Vec<_>>(),
        ["winget", "pip"]
    );
    assert_eq!(
        for_os("linux").map(|a| a.metadata().id).collect::<Vec<_>>(),
        ["apt", "pip"]
    );
    assert_eq!(for_os("unknown").count(), 0);
    assert!(on_platform("apt", "macos").is_err());
    assert!(by_id("macports;whoami").is_none());
}

use runtime::{ReadCommand, ReadOutput, ReadRunner};
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
#[derive(Default)]
struct Fixtures {
    responses: HashMap<(PathBuf, Vec<String>), Result<ReadOutput, String>>,
    calls: Mutex<Vec<ReadCommand>>,
}
impl Fixtures {
    fn text(&mut self, command: ReadCommand, text: &str) {
        self.responses.insert(
            (command.binary, command.args),
            Ok(ReadOutput::Text(text.into())),
        );
    }
    fn empty(&mut self, command: ReadCommand) {
        self.responses
            .insert((command.binary, command.args), Ok(ReadOutput::Empty));
    }
}
impl ReadRunner for Fixtures {
    fn resolve(&self, binary: &str) -> Option<PathBuf> {
        self.responses
            .keys()
            .any(|key| key.0 == std::path::Path::new(binary))
            .then(|| PathBuf::from(binary))
    }
    fn read<'a>(
        &'a self,
        command: &'a ReadCommand,
    ) -> AdapterFuture<'a, Result<ReadOutput, String>> {
        Box::pin(async move {
            self.calls.lock().unwrap().push(command.clone());
            self.responses
                .get(&(command.binary.clone(), command.args.clone()))
                .cloned()
                .unwrap_or_else(|| Err(format!("Unexpected fixture command: {command:?}")))
        })
    }
}
fn adapter(id: &str) -> &'static dyn Adapter {
    by_id(id).unwrap()
}
fn request(id: &str, name: &str, action: Action) -> Request {
    Request {
        manager: id.into(),
        package: name.into(),
        action,
    }
}
const WINGET:&str="Name            Id                    Version  Available  Source\n----------------------------------------------------------------\nGit             Git.Git               2.0      2.1        winget\n";
#[test]
fn adapter_parsers_preserve_identifiers_versions_architectures_and_descriptions() {
    let cases = [
        ("homebrew", "git 2.47.1 2.46.0\njq 1.8.2\n", "git", "2.47.1"),
        (
            "macports",
            "git @2.47.1_0 (active)\nnoise\n",
            "git",
            "2.47.1_0",
        ),
        (
            "apt",
            "installed\tlibfoo:amd64\t1:2.43.0\nconfig-files\told\t1\n",
            "libfoo:amd64",
            "1:2.43.0",
        ),
        ("winget", WINGET, "Git.Git", "2.0"),
        (
            "pip",
            r#"[{"name":"Some_Package","version":"2.0"}]"#,
            "Some_Package",
            "2.0",
        ),
    ];
    for (id, text, name, version) in cases {
        let rows = adapter(id).parse_inventory(text).unwrap();
        assert_eq!(rows[0].id, format!("{id}:{name}"));
        assert_eq!(rows[0].name, name);
        assert_eq!(rows[0].version, version);
        if id == "apt" {
            assert_eq!(rows.len(), 1);
        }
    }
    let ports = adapter("macports")
        .parse_search(
            "jq\t1.8.2\tsysutils\tJSON processor\nR-jqr\t1.3.5\tR science\tR client\nnoise\n",
            "",
        )
        .unwrap();
    assert_eq!(ports.len(), 2);
    assert_eq!(ports[1].id, "macports:R-jqr");
    assert_eq!(ports[0].version.as_deref(), Some("1.8.2"));
    let apt = adapter("apt")
        .parse_search("jq - JSON processor\nnot a package\n", "jq")
        .unwrap();
    assert_eq!(apt.len(), 1);
    assert_eq!(apt[0].description, "JSON processor");
    let brew = adapter("homebrew")
        .parse_search("jq: JSON processor\n", "jq")
        .unwrap();
    assert_eq!(brew[0].package, "jq");
    assert!(adapter("homebrew").parse_search("error", "").is_err());
    let featured = adapter("homebrew")
        .parse_search(
            r#"{"formulae":[{"name":"jq","desc":"JSON","versions":{"stable":"1.8.2"}}]}"#,
            "",
        )
        .unwrap();
    assert_eq!(featured[0].version.as_deref(), Some("1.8.2"));
    assert!(adapter("winget")
        .parse_inventory("unrecognized localized output")
        .is_err());
    assert!(adapter("pip").parse_inventory("broken JSON").is_err());
}
#[test]
fn update_parsers_use_only_reported_versions_and_keep_apt_architectures() {
    let cases = [
        (
            "macports",
            "The following ports are outdated:\njq 1.7.1_0 < 1.8.2_0\n",
            "jq",
            "1.7.1_0",
            "1.8.2_0",
        ),
        (
            "apt",
            "Listing...\nlibfoo/stable 2.1 amd64 [upgradable from: 2.0]\n",
            "libfoo:amd64",
            "2.0",
            "2.1",
        ),
        ("winget", WINGET, "Git.Git", "2.0", "2.1"),
        (
            "homebrew",
            r#"{"formulae":[{"name":"jq","installed_versions":["1.7.1"],"current_version":"1.8.2"}]}"#,
            "jq",
            "1.7.1",
            "1.8.2",
        ),
    ];
    for (id, text, name, before, after) in cases {
        let rows = adapter(id).parse_updates(text).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].package, name);
        assert_eq!(rows[0].installed_version, before);
        assert_eq!(rows[0].available_version, after);
    }
    assert!(adapter("homebrew").parse_updates("not JSON").is_err());
}
#[test]
fn fixed_plans_keep_privileges_package_boundaries_and_manager_update_targets() {
    let cases = [
        (
            "homebrew",
            "brew",
            false,
            vec!["install", "--formula", "--", "jq"],
        ),
        ("macports", "port", true, vec!["-N", "install", "jq"]),
        (
            "apt",
            "apt-get",
            true,
            vec!["-y", "--no-remove", "install", "--", "jq"],
        ),
        (
            "winget",
            "winget.exe",
            false,
            vec![
                "install",
                "--id",
                "jq",
                "--exact",
                "--disable-interactivity",
                "--source",
                "winget",
            ],
        ),
    ];
    for (id, binary, elevated, args) in cases {
        let p = plan(&request(id, "jq", Action::Install), Context::default()).unwrap();
        assert_eq!(p.executable, binary);
        assert_eq!(p.args, args);
        assert_eq!(p.requires_elevation, elevated);
        assert_eq!(adapter(id).privileged_executable().is_some(), elevated);
    }
    for a in all() {
        let id = a.metadata().id;
        for action in [Action::Install, Action::Remove, Action::Update] {
            for invalid in [
                "--help",
                "git; rm -rf /",
                "$(whoami)",
                "",
                "a\nb",
                "a/../escape",
            ] {
                assert!(
                    plan(&request(id, invalid, action), Context::default()).is_err(),
                    "{id}: {invalid}"
                );
            }
        }
        assert!(plan(
            &request(id, "other", Action::ManagerUpdate),
            Context::default()
        )
        .is_err());
    }
    let apt = plan(
        &request("apt", "apt", Action::ManagerUpdate),
        Context::default(),
    )
    .unwrap();
    assert!(apt.args.contains(&"--only-upgrade".into()));
    assert!(apt.args.contains(&"--no-remove".into()));
    assert!(plan(&request("shell", "jq", Action::Install), Context::default()).is_err());
    let pip = plan(
        &request("pip", "Some_Package", Action::Install),
        Context::default(),
    )
    .unwrap();
    assert_eq!(&pip.args[..3], ["-I", "-m", "pip"]);
    assert!(pip.args.contains(&"--no-user".into()));
    assert!(!pip.requires_elevation);
}
#[test]
fn winget_sources_and_agreements_are_owned_by_the_adapter_not_the_engine() {
    let winget = adapter("winget");
    for action in [
        Action::Install,
        Action::Remove,
        Action::Update,
        Action::ManagerUpdate,
    ] {
        let name = if action == Action::ManagerUpdate {
            "winget"
        } else {
            "Git.Git"
        };
        let declined = plan(&request("winget", name, action), Context::default()).unwrap();
        let source = declined.args.iter().position(|s| s == "--source").unwrap();
        assert_eq!(declined.args[source + 1], "winget");
        let accepted = plan(
            &request("winget", name, action),
            Context {
                store_enabled: true,
            },
        )
        .unwrap();
        if action != Action::ManagerUpdate {
            assert!(!accepted.args.contains(&"--source".into()));
        }
        assert!(!declined.args.contains(&"--accept-source-agreements".into()));
        assert!(!accepted.args.contains(&"--accept-source-agreements".into()));
    }
    assert!(winget
        .inventory_command(Context::default())
        .args
        .contains(&"--source".into()));
    assert!(!winget
        .inventory_command(Context {
            store_enabled: true
        })
        .args
        .contains(&"--source".into()));
    for query in ["", "Git"] {
        for command in winget.search_commands(query) {
            assert!(command.args.windows(2).any(|s| s == ["--source", "winget"]));
            assert!(!command.args.contains(&"--accept-source-agreements".into()));
        }
    }
}
#[test]
fn search_plans_preserve_featured_sets_and_escape_apt_expressions() {
    for id in ["homebrew", "macports", "apt"] {
        let commands = adapter(id).search_commands("");
        assert_eq!(commands.len(), 1);
        assert!(commands[0].args.join(" ").contains("jq"));
        assert!(commands[0].args.join(" ").contains("ncdu"));
    }
    assert_eq!(adapter("winget").search_commands("").len(), 24);
    assert!(adapter("apt").search_commands("c++")[0]
        .args
        .contains(&"c\\+\\+".into()));
    assert!(adapter("macports").search_commands("jq")[0]
        .args
        .contains(&"*jq*".into()));
    assert!(!adapter("pip").metadata().capabilities.search);
    assert_eq!(adapter("pip").metadata().scope, Scope::GlobalPython);
    let python = adapter("pip").environment();
    assert!(python.unset_prefixes.contains(&"PIP_"));
    assert!(python.unset_prefixes.contains(&"PYTHON"));
    assert!(python.unset_keys.contains(&"VIRTUAL_ENV"));
    assert!(adapter("homebrew")
        .environment()
        .values
        .contains(&("HOMEBREW_NO_AUTO_UPDATE", "1")));
    assert!(adapter("homebrew")
        .environment()
        .values
        .contains(&("HOMEBREW_NO_INSTALL_CLEANUP", "1")));
    assert!(adapter("apt")
        .environment()
        .values
        .contains(&("DEBIAN_FRONTEND", "noninteractive")));
    for id in ["homebrew", "macports", "apt", "winget"] {
        assert!(adapter(id).environment().unset_prefixes.is_empty());
    }
}
#[tokio::test]
async fn the_same_detector_distinguishes_missing_broken_and_empty_inventory_without_real_managers()
{
    let apt = adapter("apt");
    let context = Context::default();
    let mut fixture = Fixtures::default();
    let (missing, rows) = detect(apt, context, &fixture).await;
    assert!(!missing.available);
    assert!(missing.error.is_none());
    assert!(rows.is_empty());
    fixture.text(
        ReadCommand::new("apt", strings(&["--version"])).inventory(),
        "apt 2.4.0\n",
    );
    let (broken, _) = detect(apt, context, &fixture).await;
    assert!(broken.available);
    assert!(broken.error.is_some());
    fixture.empty(apt.inventory_command(context));
    let (empty, rows) = detect(apt, context, &fixture).await;
    assert!(empty.available);
    assert!(empty.error.is_none());
    assert_eq!(empty.package_count, 0);
    assert!(rows.is_empty());
    fixture.text(apt.inventory_command(context), "installed\tjq\t1.8.2\n");
    let (ready, rows) = detect(apt, context, &fixture).await;
    assert_eq!(ready.package_count, 1);
    assert_eq!(rows[0].name, "jq");
    assert!(ready.capabilities.install);
    assert!(ready.install_url.starts_with("https://"));
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("ipak.sqlite");
    let dashboard = crate::Dashboard {
        platform: "linux".into(),
        arch: "x86_64".into(),
        managers: vec![ready],
        packages: rows,
        scanned_at: 1,
    };
    let value = serde_json::json!([["current",{"savedAt":1,"data":dashboard}]]);
    crate::workspace_store::save(&path, "cache:inventory", &value.to_string()).unwrap();
    let restored = crate::workspace_store::load(&path).unwrap();
    let persisted: serde_json::Value = serde_json::from_str(&restored["cache:inventory"]).unwrap();
    assert_eq!(
        persisted[0][1]["data"]["managers"][0]["capabilities"]["install"],
        true
    );
    assert_eq!(persisted[0][1]["data"]["packages"][0]["id"], "apt:jq");
}
#[tokio::test]
async fn catalog_batches_keep_partial_winget_success_but_report_total_failure_and_authoritative_empty(
) {
    let winget = adapter("winget");
    let mut fixture = Fixtures::default();
    assert!(search(winget, "", &fixture).await.is_err());
    fixture.text(winget.search_commands("").remove(0), WINGET);
    let rows = search(winget, "", &fixture).await.unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].package, "Git.Git");
    fixture.empty(winget.search_commands("none").remove(0));
    assert!(search(winget, "none", &fixture).await.unwrap().is_empty());
    fixture.empty(winget.updates_command().unwrap());
    assert!(updates(winget, &fixture).await.unwrap().is_empty());
}

#[test]
fn winget_recorded_searches_keep_match_columns_out_of_versions() {
    let cases = [
        (
            "python",
            include_str!("fixtures/winget-search-python.txt"),
            "Python.Python.3.12",
            "3.12.10",
        ),
        (
            "Python",
            include_str!("fixtures/winget-search-Python-upper.txt"),
            "Python.Python.3.12",
            "3.12.10",
        ),
        (
            "python 3.12",
            include_str!("fixtures/winget-search-python-3.12.txt"),
            "Python.Python.3.12",
            "3.12.10",
        ),
        (
            "node",
            include_str!("fixtures/winget-search-node.txt"),
            "OpenJS.NodeJS.10",
            "10.24.1",
        ),
        (
            "nodejs",
            include_str!("fixtures/winget-search-nodejs.txt"),
            "OpenJS.NodeJS",
            "26.12.1",
        ),
        (
            "7zip",
            include_str!("fixtures/winget-search-7zip.txt"),
            "7zip.7zip",
            "26.06",
        ),
        (
            "c++",
            include_str!("fixtures/winget-search-cpp.txt"),
            "BrechtSanders.WinLibs.MCF.UCRT",
            "16.2.0-14.0.0-r3",
        ),
    ];
    for (query, text, id, version) in cases {
        let rows = adapter("winget").parse_search(text, query).unwrap();
        let item = rows.iter().find(|p| p.package == id).expect(query);
        assert_eq!(item.version.as_deref(), Some(version), "{query}");
        assert!(rows
            .iter()
            .all(|p| !p.version.as_ref().unwrap().contains(' ')));
        if query == "python" {
            assert_eq!(item.name, "Python 3.12");
            assert_eq!(item.description, "Python.Python.3.12");
            assert!(rows.iter().any(|p| p.package == "Python.Python.3.13"));
        }
    }
}

#[test]
fn winget_unreadable_rows_are_errors_not_empty_catalogs() {
    assert!(adapter("winget").parse_search(
        "Name        Id                 Version\n--------------------------------------\nPython 3.12 Python.Python.3.12 \n", "python").is_err());
}
