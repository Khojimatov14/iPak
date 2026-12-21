//! Built-in manager contract and registry. Add an adapter here, not switches in services.
mod apt;
mod homebrew;
mod macports;
pub mod pip;
pub mod runtime;
pub(crate) mod winget;
use crate::{
    catalog::{Package, Update},
    operations::{Action, Request},
    InstalledPackage, Manager, OperationPlan,
};
use runtime::{ReadCommand, ReadOutput, ReadRunner};
use serde::Serialize;
use std::{future::Future, path::PathBuf, pin::Pin};
pub type AdapterFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;
#[derive(Clone, Copy, Debug, Default)]
pub struct Context {
    pub store_enabled: bool,
}
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub search: bool,
    pub inventory: bool,
    pub install: bool,
    pub remove: bool,
    pub update: bool,
    pub self_update: bool,
}
impl Capabilities {
    pub const SYSTEM: Self = Self {
        search: true,
        inventory: true,
        install: true,
        remove: true,
        update: true,
        self_update: true,
    };
    pub fn supports(self, action: Action) -> bool {
        match action {
            Action::Install => self.install,
            Action::Remove => self.remove,
            Action::Update => self.update,
            Action::ManagerUpdate => self.self_update,
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    System,
    GlobalPython,
}
pub struct Metadata {
    pub id: &'static str,
    pub name: &'static str,
    pub binary: &'static str,
    pub platforms: &'static [&'static str],
    pub install_url: &'static str,
    pub capabilities: Capabilities,
    pub scope: Scope,
}
impl Metadata {
    fn status(&self) -> Manager {
        Manager {
            id: self.id.into(),
            name: self.name.into(),
            available: false,
            version: None,
            package_count: 0,
            error: None,
            capabilities: self.capabilities,
            install_url: self.install_url,
        }
    }
}
#[derive(Clone, Copy)]
pub enum SelfUpdate {
    GitHub(&'static str),
    VersionFile {
        urls: &'static [&'static str],
        parse: fn(&str) -> Option<String>,
    },
    Package(&'static str),
}
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct EnvironmentPolicy {
    pub unset_prefixes: &'static [&'static str],
    pub unset_keys: &'static [&'static str],
    pub values: &'static [(&'static str, &'static str)],
}
impl EnvironmentPolicy {
    pub(crate) fn apply(self, command: &mut tokio::process::Command) {
        for (key, _) in std::env::vars_os() {
            let name = key.to_string_lossy();
            if self
                .unset_prefixes
                .iter()
                .any(|prefix| name.starts_with(prefix))
                || self.unset_keys.contains(&name.as_ref())
            {
                command.env_remove(key);
            }
        }
        command.envs(self.values.iter().copied());
    }
}
pub trait Adapter: Sync + Send {
    fn metadata(&self) -> &'static Metadata;
    fn version_args(&self) -> Vec<String> {
        strings(&["--version"])
    }
    fn inventory_command(&self, context: Context) -> ReadCommand;
    fn parse_inventory(&self, text: &str) -> Result<Vec<InstalledPackage>, String>;
    fn search_commands(&self, query: &str) -> Vec<ReadCommand>;
    fn parse_search(&self, text: &str, query: &str) -> Result<Vec<Package>, String>;
    fn search_batch_size(&self) -> usize {
        1
    }
    fn allow_partial_search(&self) -> bool {
        false
    }
    fn updates_command(&self) -> Option<ReadCommand>;
    fn parse_updates(&self, text: &str) -> Result<Vec<Update>, String>;
    fn plan(&self, request: &Request, context: Context) -> Result<OperationPlan, String>;
    fn self_update(&self) -> Option<SelfUpdate> {
        None
    }
    fn environment(&self) -> EnvironmentPolicy {
        EnvironmentPolicy::default()
    }
    fn privileged_executable(&self) -> Option<&'static str> {
        None
    }
    fn resolve_command(&self, binary: &str) -> Option<PathBuf> {
        runtime::resolve(binary)
    }
    fn detect<'a>(
        &'a self,
        context: Context,
    ) -> AdapterFuture<'a, (Manager, Vec<InstalledPackage>)> {
        Box::pin(detect(self, context, &runtime::NATIVE))
    }
}
static ADAPTERS: [&'static dyn Adapter; 5] = [
    &homebrew::Homebrew,
    &macports::MacPorts,
    &winget::Winget,
    &apt::Apt,
    &pip::Pip,
];
pub fn all() -> &'static [&'static dyn Adapter] {
    &ADAPTERS
}
pub fn for_os(os: &str) -> impl Iterator<Item = &'static dyn Adapter> + '_ {
    all()
        .iter()
        .copied()
        .filter(move |adapter| adapter.metadata().platforms.contains(&os))
}
pub fn by_id(id: &str) -> Option<&'static dyn Adapter> {
    all()
        .iter()
        .copied()
        .find(|adapter| adapter.metadata().id == id)
}
pub fn on_platform(id: &str, os: &str) -> Result<&'static dyn Adapter, String> {
    for_os(os)
        .find(|a| a.metadata().id == id)
        .ok_or_else(|| "Manager is not supported on this operating system".into())
}
pub fn plan(request: &Request, context: Context) -> Result<OperationPlan, String> {
    let adapter = by_id(&request.manager).ok_or("Unsupported manager")?;
    crate::validate_package(&request.package)?;
    if !adapter.metadata().capabilities.supports(request.action) {
        return Err("This action is not supported by the manager".into());
    }
    adapter.plan(request, context)
}
pub(crate) fn strings(values: &[&str]) -> Vec<String> {
    values.iter().map(|s| s.to_string()).collect()
}
pub(crate) fn mutation(binary: &str, args: Vec<String>, elevated: bool) -> OperationPlan {
    OperationPlan {
        executable: binary.into(),
        args,
        requires_elevation: elevated,
    }
}
pub(crate) fn package(
    id: &str,
    name: &str,
    description: &str,
    version: Option<&str>,
    category: &str,
) -> Option<Package> {
    crate::validate_package(name).ok()?;
    Some(Package {
        id: format!("{id}:{name}"),
        package: name.into(),
        name: name.into(),
        manager: id.into(),
        description: description.chars().take(320).collect(),
        version: version.filter(|v| !v.is_empty()).map(String::from),
        category: category.into(),
    })
}
pub(crate) fn installed(id: &str, name: &str, version: &str) -> InstalledPackage {
    InstalledPackage {
        id: format!("{id}:{name}"),
        name: name.into(),
        manager: id.into(),
        version: version.into(),
    }
}
pub async fn detect<A: Adapter + ?Sized>(
    adapter: &A,
    context: Context,
    runner: &dyn ReadRunner,
) -> (Manager, Vec<InstalledPackage>) {
    let metadata = adapter.metadata();
    let mut manager = metadata.status();
    // Missing managers stay distinguishable from a manager with unreadable inventory.
    if runner.resolve(metadata.binary).is_none() {
        return (manager, vec![]);
    }
    let version = ReadCommand::new(metadata.binary, adapter.version_args())
        .inventory()
        .environment(adapter.environment());
    match runner.read(&version).await {
        Ok(ReadOutput::Text(text)) => {
            manager.available = true;
            manager.version = text.lines().next().map(|s| s.chars().take(90).collect());
        }
        Ok(ReadOutput::Empty) => {
            manager.error = Some("Manager version was empty".into());
            return (manager, vec![]);
        }
        Err(error) => {
            manager.error = Some(error);
            return (manager, vec![]);
        }
    }
    if !metadata.capabilities.inventory {
        manager.error = Some("Manager does not support inventory reads".into());
        return (manager, vec![]);
    }
    let inventory = adapter
        .inventory_command(context)
        .environment(adapter.environment());
    let result = match runner.read(&inventory).await {
        Ok(ReadOutput::Text(text)) => adapter.parse_inventory(&text),
        Ok(ReadOutput::Empty) => Ok(vec![]),
        Err(error) => Err(error),
    };
    match result {
        Ok(packages) => {
            manager.package_count = packages.len();
            (manager, packages)
        }
        Err(error) => {
            manager.error = Some(error);
            (manager, vec![])
        }
    }
}
pub async fn search(
    adapter: &'static dyn Adapter,
    query: &str,
    runner: &dyn ReadRunner,
) -> Result<Vec<Package>, String> {
    let commands: Vec<_> = adapter
        .search_commands(query)
        .into_iter()
        .map(|command| command.environment(adapter.environment()))
        .collect();
    let mut result = vec![];
    let mut successes = 0;
    for chunk in commands.chunks(adapter.search_batch_size().max(1)) {
        let jobs = chunk.iter().map(|command| async move {
            match runner.read(command).await? {
                ReadOutput::Text(text) => adapter.parse_search(&text, query),
                ReadOutput::Empty => Ok(vec![]),
            }
        });
        // Borrowed read futures keep fixture runners injectable and cancellation local.
        for job in futures_util::future::join_all(jobs).await {
            match job {
                Ok(rows) => {
                    successes += 1;
                    result.extend(rows)
                }
                Err(error) if !adapter.allow_partial_search() => return Err(error),
                Err(_) => {}
            }
        }
    }
    if successes == 0 {
        return Err("Manager catalog could not be read".into());
    }
    Ok(result)
}
pub async fn updates(
    adapter: &dyn Adapter,
    runner: &dyn ReadRunner,
) -> Result<Vec<Update>, String> {
    let command = adapter
        .updates_command()
        .ok_or("Manager does not expose an aggregate update catalog")?
        .environment(adapter.environment());
    match runner.read(&command).await? {
        ReadOutput::Text(text) => adapter.parse_updates(&text),
        ReadOutput::Empty => Ok(vec![]),
    }
}
#[cfg(test)]
mod tests;
