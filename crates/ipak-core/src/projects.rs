//! Project-scoped Python environments. Paths are granted only by the native picker.
use crate::operations::{Action, Engine, Request};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
};
use tokio::time::{timeout, Duration};

#[derive(Default)]
pub struct Projects(
    Mutex<HashMap<String, PathBuf>>,
    std::sync::atomic::AtomicU64,
    Option<PathBuf>,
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
    pub available: bool,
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
    crate::managers::pip::global_python()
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
    /// Restore only paths previously granted by the native folder picker.
    /// The registry lives in iPak's database, never inside a project.
    pub fn open(database: &Path) -> Result<Self, String> {
        let db = Self::database(database)?;
        let mut statement = db
            .prepare("SELECT id, path FROM connected_projects ORDER BY id")
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, u64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut paths = HashMap::new();
        for row in rows {
            let (id, path) = row.map_err(|e| e.to_string())?;
            paths.insert(format!("project-{id}"), PathBuf::from(path));
        }
        Ok(Self(
            Mutex::new(paths),
            Default::default(),
            Some(database.into()),
        ))
    }
    fn database(path: &Path) -> Result<rusqlite::Connection, String> {
        let db = crate::store::connect(path)?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS connected_projects (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL UNIQUE);").map_err(|e| e.to_string())?;
        Ok(db)
    }
    pub fn list(&self) -> Vec<Project> {
        let mut paths: Vec<_> = self
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|(id, root)| (id.clone(), root.clone()))
            .collect();
        paths.sort_by_key(|(id, _)| {
            id.strip_prefix("project-")
                .and_then(|n| n.parse::<u64>().ok())
                .unwrap_or(0)
        });
        paths
            .into_iter()
            .map(|(id, root)| {
                self.describe(&id).unwrap_or_else(|_| Project {
                    id,
                    name: root
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                    path: root.to_string_lossy().into_owned(),
                    environment: None,
                    requirements: vec![],
                    python_available: false,
                    available: false,
                })
            })
            .collect()
    }
    pub fn select(&self, path: PathBuf) -> Result<Project, String> {
        let root = dunce::canonicalize(path).map_err(|e| e.to_string())?;
        if !root.is_dir() {
            return Err("Choose a project folder.".into());
        }
        // Validate before persisting a grant; malformed environments do not create hidden entries.
        environment(&root)?;
        let mut paths = self.0.lock().unwrap();
        let id = if let Some((id, _)) = paths.iter().find(|(_, p)| **p == root) {
            id.clone()
        } else if let Some(database) = &self.2 {
            let path = root.to_str().ok_or("Project path is not valid Unicode.")?;
            let db = Self::database(database)?;
            db.execute(
                "INSERT INTO connected_projects(path) VALUES (?1) ON CONFLICT(path) DO NOTHING",
                [path],
            )
            .map_err(|e| e.to_string())?;
            let id: u64 = db
                .query_row(
                    "SELECT id FROM connected_projects WHERE path=?1",
                    [path],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            format!("project-{id}")
        } else {
            format!(
                "project-{}",
                self.1.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1
            )
        };
        paths.insert(id.clone(), root);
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
        let mut paths = self.0.lock().unwrap();
        if !paths.contains_key(id) {
            return Err("Project is no longer connected.".into());
        }
        if let Some(database) = &self.2 {
            let number = id
                .strip_prefix("project-")
                .ok_or("Invalid project identifier.")?;
            // Delete only the registry row. Never remove a directory or project file.
            Self::database(database)?
                .execute("DELETE FROM connected_projects WHERE id=?1", [number])
                .map_err(|e| e.to_string())?;
        }
        paths.remove(id);
        Ok(())
    }
    fn root(&self, id: &str) -> Result<PathBuf, String> {
        let root = self
            .0
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or("Select this project using the folder picker first.")?;
        let current = dunce::canonicalize(&root)
            .map_err(|_| "Project folder is unavailable. Choose it again if it was moved.")?;
        if !current.is_dir() || current != root {
            return Err(
                "Project folder has changed. Select it using the folder picker again.".into(),
            );
        }
        Ok(root)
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
            available: true,
        })
    }
    pub async fn inventory(&self, id: &str, check_updates: bool) -> Result<Inventory, String> {
        let root = self.root(id)?;
        let dir = environment(&root)?.ok_or("Create a virtual environment first.")?;
        let python = python_in(&dir);
        let packages = read_packages(&python, false).await?;
        if !check_updates {
            return Ok(Inventory {
                packages,
                outdated: vec![],
                issue: None,
            });
        }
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
    pub async fn outdated(&self, id: &str) -> Result<Vec<Package>, String> {
        let root = self.root(id)?;
        let dir = environment(&root)?.ok_or("Create a virtual environment first.")?;
        read_packages(&python_in(&dir), true).await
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
    let mut cmd = crate::process::command(python);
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

#[cfg(test)]
mod persistence_tests {
    use super::*;

    fn fixture(root: &Path) {
        std::fs::create_dir(root.join(".venv")).unwrap();
        std::fs::write(root.join(".venv/pyvenv.cfg"), "home = fixture\n").unwrap();
        std::fs::write(root.join("requirements.txt"), "requests==2.0\n").unwrap();
        std::fs::write(root.join("main.py"), "# user-owned source\n").unwrap();
    }
    fn contents(root: &Path) -> Vec<Vec<u8>> {
        [".venv/pyvenv.cfg", "requirements.txt", "main.py"]
            .iter()
            .map(|p| std::fs::read(root.join(p)).unwrap())
            .collect()
    }
    #[test]
    fn connections_survive_restart_without_touching_files_or_preferences() {
        let data = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        fixture(project.path());
        let before = contents(project.path());
        let database = data.path().join("ipak.sqlite");
        let preferences = crate::Preferences {
            theme: "light".into(),
            compact: true,
            reduce_motion: true,
            language: "uz".into(),
        };
        crate::store::save(&database, &preferences).unwrap();
        let projects = Projects::open(&database).unwrap();
        let selected = projects.select(project.path().into()).unwrap();
        assert_eq!(
            projects.select(project.path().into()).unwrap().id,
            selected.id
        );
        drop(projects);
        let restored = Projects::open(&database).unwrap();
        let list = restored.list();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, selected.id);
        assert!(list[0].available);
        assert_eq!(list[0].environment.as_deref(), Some(".venv"));
        assert_eq!(list[0].requirements, ["requirements.txt"]);
        assert_eq!(contents(project.path()), before);
        assert_eq!(
            serde_json::to_value(crate::store::load(&database).unwrap()).unwrap(),
            serde_json::to_value(preferences).unwrap()
        );
    }
    #[test]
    fn disconnect_is_permanent_but_never_removes_project_files() {
        let data = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        fixture(project.path());
        let before = contents(project.path());
        let database = data.path().join("ipak.sqlite");
        let service = Projects::open(&database).unwrap();
        let selected = service.select(project.path().into()).unwrap();
        service
            .disconnect(&selected.id, &Engine::default())
            .unwrap();
        drop(service);
        let restored = Projects::open(&database).unwrap();
        assert!(restored.list().is_empty());
        assert!(restored.describe(&selected.id).is_err());
        let next = restored.select(project.path().into()).unwrap();
        assert_ne!(next.id, selected.id);
        assert_eq!(contents(project.path()), before);
    }
    #[test]
    fn missing_project_stays_visible_and_cannot_launch_operations() {
        let data = tempfile::tempdir().unwrap();
        let root = data.path().join("project");
        let moved = data.path().join("moved");
        std::fs::create_dir(&root).unwrap();
        fixture(&root);
        let before = contents(&root);
        let database = data.path().join("ipak.sqlite");
        let service = Projects::open(&database).unwrap();
        let selected = service.select(root.clone()).unwrap();
        drop(service);
        std::fs::rename(&root, &moved).unwrap();
        let restored = Projects::open(&database).unwrap();
        assert_eq!(restored.list().len(), 1);
        assert!(!restored.list()[0].available);
        let engine = Engine::default();
        assert!(restored
            .start(
                &engine,
                Change {
                    project: selected.id.clone(),
                    action: "create".into(),
                    package: None,
                    requirements: None,
                    packages: vec![]
                }
            )
            .is_err());
        assert!(engine.snapshot().is_none());
        std::fs::rename(&moved, &root).unwrap();
        assert!(restored.list()[0].available);
        restored.disconnect(&selected.id, &engine).unwrap();
        assert_eq!(contents(&root), before);
    }
    #[cfg(unix)]
    #[test]
    fn restored_project_cannot_be_redirected_to_another_folder() {
        let data = tempfile::tempdir().unwrap();
        let root = data.path().join("project");
        let moved = data.path().join("original");
        let external = tempfile::tempdir().unwrap();
        std::fs::create_dir(&root).unwrap();
        let database = data.path().join("ipak.sqlite");
        let service = Projects::open(&database).unwrap();
        let selected = service.select(root.clone()).unwrap();
        drop(service);
        std::fs::rename(&root, &moved).unwrap();
        std::os::unix::fs::symlink(external.path(), &root).unwrap();
        let restored = Projects::open(&database).unwrap();
        assert!(!restored.list()[0].available);
        assert!(restored.root(&selected.id).is_err());
    }
    #[test]
    fn failed_database_writes_do_not_change_connected_projects() {
        let data = tempfile::tempdir().unwrap();
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let database = data.path().join("ipak.sqlite");
        let service = Projects::open(&database).unwrap();
        let selected = service.select(first.path().into()).unwrap();
        let db = Projects::database(&database).unwrap();
        db.execute_batch("CREATE TRIGGER reject_insert BEFORE INSERT ON connected_projects BEGIN SELECT RAISE(ABORT, 'fixture'); END; CREATE TRIGGER reject_delete BEFORE DELETE ON connected_projects BEGIN SELECT RAISE(ABORT, 'fixture'); END;").unwrap();
        assert!(service.select(second.path().into()).is_err());
        assert!(service
            .disconnect(&selected.id, &Engine::default())
            .is_err());
        assert_eq!(service.list().len(), 1);
        assert_eq!(Projects::open(&database).unwrap().list()[0].id, selected.id);
    }
}

#[cfg(all(test, unix))]
mod inventory_phase_tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    #[tokio::test]
    async fn local_inventory_does_not_wait_for_or_start_the_update_index_check() {
        let root = tempfile::tempdir().unwrap();
        let bin = root.path().join(".venv/bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(root.path().join(".venv/pyvenv.cfg"), "home = fixture").unwrap();
        let python = bin.join("python");
        std::fs::write(
            &python,
            r##"#!/bin/sh
for arg do
  if [ "$arg" = "--outdated" ]; then
    printf called > "${0%/*}/update-check"
    exit 9
  fi
done
printf '%s' '[{"name":"fixture","version":"1"}]'
"##,
        )
        .unwrap();
        std::fs::set_permissions(&python, std::fs::Permissions::from_mode(0o700)).unwrap();
        let projects = Projects::default();
        let selected = projects.select(root.path().into()).unwrap();
        let list = projects.inventory(&selected.id, false).await.unwrap();
        assert_eq!(list.packages[0].name, "fixture");
        assert!(list.outdated.is_empty() && list.issue.is_none());
        assert!(!bin.join("update-check").exists());
        assert!(projects.outdated(&selected.id).await.is_err());
        assert!(bin.join("update-check").is_file());
    }
}
