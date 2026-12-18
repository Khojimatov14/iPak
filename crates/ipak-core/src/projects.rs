//! Project-scoped Python environments. Paths are granted only by the native picker.
use crate::operations::{Action, Engine, Request};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
};
use tokio::{
    process::Command,
    time::{timeout, Duration},
};

#[derive(Default)]
pub struct Projects(
    Mutex<HashMap<String, PathBuf>>,
    std::sync::atomic::AtomicU64,
);
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub environment: Option<String>,
    pub requirements: Vec<String>,
    pub python_available: bool,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Package {
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub latest_version: Option<String>,
}
#[derive(Serialize)]
pub struct Inventory {
    pub packages: Vec<Package>,
    pub outdated: Vec<Package>,
    pub issue: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Change {
    pub project: String,
    pub action: String,
    pub package: Option<String>,
    pub requirements: Option<String>,
    #[serde(default)]
    pub packages: Vec<String>,
}
fn environment(root: &Path) -> Result<Option<PathBuf>, String> {
    for name in [".venv", "venv"] {
        let dir = root.join(name);
        if dir.exists() || dir.symlink_metadata().is_ok() {
            if dir
                .symlink_metadata()
                .map_err(|e| e.to_string())?
                .file_type()
                .is_symlink()
            {
                return Err("Environment directories must belong to the selected project, not be symbolic links.".into());
            }
            let cfg = dir.join("pyvenv.cfg");
            let cfg_path = dunce::canonicalize(&cfg).map_err(|_| {
                "An existing environment is incomplete. Choose another project or repair it first."
            })?;
            if !cfg_path.starts_with(&dir) {
                return Err("Environment configuration leaves the project.".into());
            }
            return Ok(Some(dir));
        }
    }
    Ok(None)
}
fn python_in(dir: &Path) -> PathBuf {
    if cfg!(windows) {
        dir.join("Scripts/python.exe")
    } else {
        dir.join("bin/python")
    }
}
pub(crate) fn system_python() -> Option<PathBuf> {
    crate::pip::global_python()
}
fn requirements(root: &Path) -> Vec<String> {
    let mut found = Vec::new();
    for dir in [root.to_path_buf(), root.join("requirements")] {
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                if p.extension().is_some_and(|x| x == "txt")
                    && (dir != root || name.starts_with("requirements"))
                    && confined_file(root, &p).is_ok()
                {
                    if let Ok(relative) = p.strip_prefix(root) {
                        found.push(relative.to_string_lossy().into_owned());
                    }
                }
            }
        }
    }
    found.sort();
    found.truncate(100);
    found
}
fn confined_file(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let p = dunce::canonicalize(path).map_err(|_| "Requirements file no longer exists")?;
    if !p.starts_with(root) || !p.is_file() {
        return Err("Requirements file must be inside the selected project.".into());
    }
    Ok(p)
}
impl Projects {
    pub fn select(&self, path: PathBuf) -> Result<Project, String> {
        let root = dunce::canonicalize(path).map_err(|e| e.to_string())?;
        if !root.is_dir() {
            return Err("Choose a project folder.".into());
        }
        let mut paths = self.0.lock().unwrap();
        let id = paths
            .iter()
            .find(|(_, p)| **p == root)
            .map(|(id, _)| id.clone())
            .unwrap_or_else(|| {
                format!(
                    "project-{}",
                    self.1.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1
                )
            });
        paths.insert(id.clone(), root.clone());
        drop(paths);
        self.describe(&id)
    }
    pub fn disconnect(&self, id: &str, engine: &Engine) -> Result<(), String> {
        if engine
            .snapshot()
            .is_some_and(|op| ["running", "cancelling"].contains(&op.status.as_str()))
        {
            return Err(
                "Finish or cancel the current operation before disconnecting a project.".into(),
            );
        }
        self.0
            .lock()
            .unwrap()
            .remove(id)
            .ok_or("Project is no longer connected.")?;
        Ok(())
    }
    fn root(&self, id: &str) -> Result<PathBuf, String> {
        self.0
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or("Select this project using the folder picker first.".into())
    }
    pub fn describe(&self, id: &str) -> Result<Project, String> {
        let root = self.root(id)?;
        let env = environment(&root)?;
        Ok(Project {
            id: id.into(),
            name: root
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            path: root.to_string_lossy().into_owned(),
            environment: env.map(|p| p.file_name().unwrap().to_string_lossy().into_owned()),
            requirements: requirements(&root),
            python_available: system_python().is_some(),
        })
    }
    pub async fn inventory(&self, id: &str) -> Result<Inventory, String> {
        let root = self.root(id)?;
        let dir = environment(&root)?.ok_or("Create a virtual environment first.")?;
        let python = python_in(&dir);
        let packages = read_packages(&python, false).await?;
        let (outdated, issue) = match read_packages(&python, true).await {
            Ok(p) => (p, None),
            Err(e) => (vec![], Some(e)),
        };
        Ok(Inventory {
            packages,
            outdated,
            issue,
        })
    }
    pub fn start(&self, engine: &Engine, change: Change) -> Result<u64, String> {
        let root = self.root(&change.project)?;
        let dir = environment(&root)?;
        let (python, args, label, action, venv) = match change.action.as_str() {
            "create" => {
                if dir.is_some() {
                    return Err("A virtual environment already exists.".into());
                }
                (
                    system_python().ok_or("Install Python 3 before creating an environment.")?,
                    vec![
                        "-I".into(),
                        "-m".into(),
                        "venv".into(),
                        root.join(".venv").to_string_lossy().into_owned(),
                    ],
                    ".venv".to_string(),
                    Action::Install,
                    false,
                )
            }
            "requirements" => {
                let selected = change.requirements.ok_or("Choose a requirements file.")?;
                if !requirements(&root).contains(&selected) {
                    return Err("Choose a detected requirements file.".into());
                }
                let path = confined_file(&root, &root.join(&selected))?;
                let python = python_in(&dir.ok_or("Create a virtual environment first.")?);
                (
                    python,
                    vec![
                        "-I".into(),
                        "-m".into(),
                        "pip".into(),
                        "--isolated".into(),
                        "--disable-pip-version-check".into(),
                        "--no-input".into(),
                        "install".into(),
                        "--require-virtualenv".into(),
                        "-r".into(),
                        path.to_string_lossy().into_owned(),
                    ],
                    selected,
                    Action::Install,
                    true,
                )
            }
            "removeMany" => {
                let names = removal_names(change.packages)?;
                let label = format!("{} packages", names.len());
                let mut args: Vec<String> = [
                    "-I",
                    "-m",
                    "pip",
                    "--isolated",
                    "--disable-pip-version-check",
                    "--no-input",
                    "uninstall",
                    "--require-virtualenv",
                    "-y",
                    "--",
                ]
                .into_iter()
                .map(String::from)
                .collect();
                args.extend(names);
                (
                    python_in(&dir.ok_or("Create a virtual environment first.")?),
                    args,
                    label,
                    Action::Remove,
                    true,
                )
            }
            "install" | "remove" | "update" => {
                let name = change.package.ok_or("Enter a Python package name.")?;
                validate_name(&name)?;
                let action = match change.action.as_str() {
                    "remove" => Action::Remove,
                    "update" => Action::Update,
                    _ => Action::Install,
                };
                let mut args: Vec<String> = [
                    "-I",
                    "-m",
                    "pip",
                    "--isolated",
                    "--disable-pip-version-check",
                    "--no-input",
                ]
                .into_iter()
                .map(String::from)
                .collect();
                args.push(
                    if action == Action::Remove {
                        "uninstall"
                    } else {
                        "install"
                    }
                    .into(),
                );
                args.push("--require-virtualenv".into());
                if action == Action::Remove {
                    args.push("-y".into());
                }
                if action == Action::Update {
                    args.push("--upgrade".into());
                }
                args.push(name.clone());
                (
                    python_in(&dir.ok_or("Create a virtual environment first.")?),
                    args,
                    name,
                    action,
                    true,
                )
            }
            _ => return Err("Unknown environment action.".into()),
        };
        if !python.is_file() {
            return Err("The environment Python executable is missing.".into());
        }
        engine.launch_project(
            Request {
                manager: "venv".into(),
                package: label,
                action,
            },
            python,
            args,
            root,
            venv,
        )
    }
}
pub(crate) fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.len() > 128
        || !name.as_bytes()[0].is_ascii_alphanumeric()
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    {
        return Err("Use a package name such as requests or Django.".into());
    }
    Ok(())
}
pub(crate) async fn read_packages(python: &Path, outdated: bool) -> Result<Vec<Package>, String> {
    let mut cmd = Command::new(python);
    cmd.args([
        "-I",
        "-m",
        "pip",
        "--isolated",
        "--disable-pip-version-check",
        "--no-input",
        "list",
        "--local",
        "--format=json",
    ]);
    if outdated {
        cmd.arg("--outdated");
    }
    cmd.env_remove("PYTHONPATH")
        .env_remove("PYTHONHOME")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .kill_on_drop(true);
    // Bound output before parsing; do not hold unlimited child output in memory.
    let mut child = cmd.spawn().map_err(|_| {
        "Could not open the environment Python. Repair or recreate the environment."
    })?;
    let mut stdout = child.stdout.take().unwrap();
    let result=timeout(Duration::from_secs(45),async {
        use tokio::io::AsyncReadExt;
        let mut bytes=Vec::new(); (&mut stdout).take(4*1024*1024+1).read_to_end(&mut bytes).await.map_err(|e|e.to_string())?;
        if bytes.len()>4*1024*1024 {return Err("Environment package list is too large.".into());}
        if !child.wait().await.map_err(|e|e.to_string())?.success(){return Err("Could not read pip packages. Ensure pip is installed and the package index is reachable.".into());}
        serde_json::from_slice(&bytes).map_err(|_|"Python returned an unreadable package list.".into())
    }).await;
    result.map_err(|_| "The environment package check timed out.".to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_cannot_inject_pip_options_or_paths() {
        for s in [
            "--target",
            "a;ls",
            "../x",
            "https://x",
            "name==1",
            "a b",
            "",
        ] {
            assert!(validate_name(s).is_err());
        }
        for s in ["requests", "Pillow", "typing_extensions"] {
            assert!(validate_name(s).is_ok());
        }
    }
    #[test]
    fn picker_grants_scope_and_discovers_requirements() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("requirements-dev.txt"), "requests").unwrap();
        let p = Projects::default();
        assert!(p.describe("project-1").is_err());
        let d = p.select(t.path().into()).unwrap();
        assert_eq!(d.requirements, vec!["requirements-dev.txt"]);
        assert!(d.environment.is_none());
        assert!(confined_file(t.path(), &t.path().join("../missing.txt")).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn rejects_environment_symlink_and_external_requirements() {
        let t = tempfile::tempdir().unwrap();
        let external = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(external.path(), t.path().join(".venv")).unwrap();
        assert!(environment(t.path()).is_err());
        std::fs::write(external.path().join("x.txt"), "").unwrap();
        std::os::unix::fs::symlink(
            external.path().join("x.txt"),
            t.path().join("requirements.txt"),
        )
        .unwrap();
        assert!(requirements(t.path()).is_empty());
    }
}

#[cfg(test)]
mod integration_tests {
    use super::*;
    async fn finish(engine: &Engine) -> crate::operations::Operation {
        timeout(Duration::from_secs(90), async {
            loop {
                let op = engine.snapshot().unwrap();
                if !["running", "cancelling"].contains(&op.status.as_str()) {
                    return op;
                }
                tokio::time::sleep(Duration::from_millis(30)).await;
            }
        })
        .await
        .unwrap()
    }
    #[tokio::test]
    #[ignore = "Creates an isolated temporary environment with the host Python; no packages downloaded"]
    async fn real_project_environment_round_trip() {
        let root = tempfile::tempdir().unwrap();
        let projects = Projects::default();
        let selected = projects.select(root.path().to_path_buf()).unwrap();
        let engine = Engine::default();
        let create = || Change {
            project: selected.id.clone(),
            action: "create".into(),
            package: None,
            requirements: None,
            packages: vec![],
        };
        projects.start(&engine, create()).unwrap();
        assert!(projects.start(&engine, create()).is_err());
        let op = finish(&engine).await;
        assert_eq!(op.status, "succeeded", "{:?}", op.logs);
        assert_eq!(
            projects
                .describe(&selected.id)
                .unwrap()
                .environment
                .as_deref(),
            Some(".venv")
        );
        // Offline JSON inventory proves pip is bound to the selected environment.
        let python = python_in(&root.path().join(".venv"));
        let list = read_packages(&python, false).await.unwrap();
        assert!(list.iter().any(|p| p.name == "pip"));
        std::fs::write(
            root.path().join("requirements.txt"),
            "# Empty offline fixture\n",
        )
        .unwrap();
        projects
            .start(
                &engine,
                Change {
                    project: selected.id.clone(),
                    action: "requirements".into(),
                    package: None,
                    requirements: Some("requirements.txt".into()),
                    packages: vec![],
                },
            )
            .unwrap();
        let op = finish(&engine).await;
        assert_eq!(op.status, "succeeded", "{:?}", op.logs);

        // Disposable dist-info fixtures exercise a real pip batch uninstall offline.
        #[cfg(windows)]
        let site = root.path().join(".venv/Lib/site-packages");
        #[cfg(not(windows))]
        let site = std::fs::read_dir(root.path().join(".venv/lib"))
            .unwrap()
            .flatten()
            .map(|e| e.path().join("site-packages"))
            .find(|p| p.is_dir())
            .unwrap();
        let names = ["ipak-fixture-alpha", "ipak-fixture-beta"];
        for name in names {
            let info = format!("{}-1.0.dist-info", name.replace('-', "_"));
            let dir = site.join(&info);
            std::fs::create_dir(&dir).unwrap();
            std::fs::write(
                dir.join("METADATA"),
                format!("Metadata-Version: 2.1\nName: {name}\nVersion: 1.0\n"),
            )
            .unwrap();
            std::fs::write(dir.join("INSTALLER"), "pip\n").unwrap();
            std::fs::write(
                dir.join("RECORD"),
                format!("{info}/METADATA,,\n{info}/INSTALLER,,\n{info}/RECORD,,\n"),
            )
            .unwrap();
        }
        let list = read_packages(&python, false).await.unwrap();
        assert!(names.iter().all(|n| list.iter().any(|p| p.name == *n)));
        projects
            .start(
                &engine,
                Change {
                    project: selected.id.clone(),
                    action: "removeMany".into(),
                    package: None,
                    requirements: None,
                    packages: names.into_iter().map(String::from).collect(),
                },
            )
            .unwrap();
        let op = finish(&engine).await;
        assert_eq!(op.status, "succeeded", "{:?}", op.logs);
        let list = read_packages(&python, false).await.unwrap();
        assert!(!list.iter().any(|p| names.contains(&p.name.as_str())));
        projects.disconnect(&selected.id, &engine).unwrap();
        assert!(root.path().join(".venv/pyvenv.cfg").is_file());
        assert!(root.path().join("requirements.txt").is_file());
    }
    #[test]
    fn unselected_project_and_unknown_actions_never_launch() {
        let p = Projects::default();
        let e = Engine::default();
        assert!(p
            .start(
                &e,
                Change {
                    project: "/tmp".into(),
                    action: "create".into(),
                    package: None,
                    requirements: None,
                    packages: vec![],
                }
            )
            .is_err());
        let t = tempfile::tempdir().unwrap();
        let selected = p.select(t.path().into()).unwrap();
        assert!(p
            .start(
                &e,
                Change {
                    project: selected.id,
                    action: "shell".into(),
                    package: Some("whoami".into()),
                    requirements: None,
                    packages: vec![],
                }
            )
            .is_err());
        assert!(e.snapshot().is_none());
    }
}

fn removal_names(names: Vec<String>) -> Result<Vec<String>, String> {
    if names.is_empty() || names.len() > 100 {
        return Err("Select between 1 and 100 packages.".into());
    }
    let mut unique = std::collections::BTreeMap::new();
    for name in names {
        validate_name(&name)?;
        unique.insert(name.to_ascii_lowercase().replace('_', "-"), name);
    }
    Ok(unique.into_values().collect())
}
#[cfg(test)]
mod disconnect_and_batch_tests {
    use super::*;
    #[test]
    fn disconnect_preserves_every_file_and_revokes_access() {
        let root = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        std::fs::create_dir(root.path().join(".venv")).unwrap();
        std::fs::write(root.path().join(".venv/pyvenv.cfg"), "home = fixture").unwrap();
        std::fs::write(root.path().join("requirements.txt"), "requests").unwrap();
        std::fs::write(root.path().join("main.py"), "user-owned").unwrap();
        let service = Projects::default();
        let engine = Engine::default();
        let p = service.select(root.path().into()).unwrap();
        service.disconnect(&p.id, &engine).unwrap();
        assert!(service.describe(&p.id).is_err());
        assert_eq!(
            std::fs::read_to_string(root.path().join("main.py")).unwrap(),
            "user-owned"
        );
        assert!(root.path().join(".venv/pyvenv.cfg").is_file());
        assert!(root.path().join("requirements.txt").is_file());
        let next = service.select(other.path().into()).unwrap();
        assert_ne!(p.id, next.id);
    }
    #[test]
    fn batch_is_bounded_validated_and_deduplicated_before_launch() {
        assert!(removal_names(vec![]).is_err());
        assert!(removal_names(vec!["x".into(); 101]).is_err());
        assert!(removal_names(vec!["requests".into(), "--all".into()]).is_err());
        assert_eq!(
            removal_names(vec!["requests".into(), "Requests".into()])
                .unwrap()
                .len(),
            1
        );
    }
}
