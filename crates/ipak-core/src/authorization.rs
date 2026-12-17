//! Secrets never enter operation snapshots, plans, arguments, environment or SQLite.
use serde::Deserialize;
use zeroize::{Zeroize, Zeroizing};
pub type Secret = Zeroizing<String>;
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Authorization {
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub use_saved: bool,
    #[serde(default)]
    pub remember: bool,
    #[serde(default)]
    pub consent_to_store: bool,
}
impl Drop for Authorization {
    fn drop(&mut self) {
        if let Some(p) = self.password.as_mut() {
            p.zeroize();
        }
    }
}
pub struct Session {
    pub password: Secret,
    pub remember: bool,
}
pub trait CredentialStore: Send + Sync {
    fn load(&self) -> Result<Secret, String>;
    fn save(&self, secret: &str) -> Result<(), String>;
    fn delete(&self) -> Result<(), String>;
}
pub struct OsCredentialStore {
    #[cfg_attr(not(any(target_os = "macos", target_os = "linux")), allow(dead_code))]
    service: String,
}
impl Default for OsCredentialStore {
    fn default() -> Self {
        Self {
            service: "io.github.khojimatov14.ipak.administrator".into(),
        }
    }
}
// Serialize store access; never fall back to a plaintext file or a mock store.
static STORE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn entry(service: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(service, "local-administrator").map_err(|_| {
        "OS credential store is unavailable; use a password for this operation only.".into()
    })
}
impl CredentialStore for OsCredentialStore {
    fn load(&self) -> Result<Secret, String> {
        let _lock = STORE_LOCK.lock().map_err(|_| "Credential store is busy")?;
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            entry(&self.service)?.get_password().map(Zeroizing::new).map_err(|_| "Saved password could not be read. Unlock your OS keychain or enter a password again.".into())
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        {
            Err("Administrator credential storage is only supported for APT and MacPorts.".into())
        }
    }
    fn save(&self, secret: &str) -> Result<(), String> {
        let _lock = STORE_LOCK.lock().map_err(|_| "Credential store is busy")?;
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            entry(&self.service)?.set_password(secret).map_err(|_| "Operation succeeded, but the password was NOT saved. Unlock/configure the OS keychain and try again.".into())
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        {
            let _ = secret;
            Err("Credential storage is unavailable on this platform.".into())
        }
    }
    fn delete(&self) -> Result<(), String> {
        let _lock = STORE_LOCK.lock().map_err(|_| "Credential store is busy")?;
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            match entry(&self.service)?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(_) => Err(
                    "Could not delete the saved password. Unlock your OS keychain and retry."
                        .into(),
                ),
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        {
            Err("Credential storage is unavailable on this platform.".into())
        }
    }
}
pub fn resolve(mut auth: Authorization, store: &dyn CredentialStore) -> Result<Session, String> {
    if auth.remember && !auth.consent_to_store {
        return Err("Explicit consent is required before saving a password.".into());
    }
    if auth.use_saved && (auth.password.is_some() || auth.remember) {
        return Err("Choose either a saved password or a newly entered password.".into());
    }
    let password = if auth.use_saved {
        store.load()?
    } else {
        Zeroizing::new(
            auth.password
                .take()
                .ok_or("Enter your login password to authorize this operation.")?,
        )
    };
    if password.is_empty() || password.len() > 1024 || password.contains(['\n', '\r', '\0']) {
        return Err("Password must be 1–1024 bytes and cannot contain line breaks.".into());
    }
    Ok(Session {
        password,
        remember: auth.remember,
    })
}
/// Root-only branch of the same signed executable. Closes password stdin before
/// exec, including NOPASSWD policies where sudo does not consume the password.
/// Only two fixed root-owned manager locations can be invoked; no GUI is started.
pub fn privileged_entry(args: &[String]) -> Option<i32> {
    if args.get(1).map(String::as_str) != Some("--ipak-privileged-operation") {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::{fs::MetadataExt, process::CommandExt};
        if unsafe { libc::geteuid() } != 0 || args.len() != 5 {
            return Some(77);
        }
        let action = match args[3].as_str() {
            "install" => crate::operations::Action::Install,
            "remove" => crate::operations::Action::Remove,
            "update" => crate::operations::Action::Update,
            _ => return Some(64),
        };
        let target = match (std::env::consts::OS, args[2].as_str()) {
            ("macos", "macports") => "/opt/local/bin/port",
            ("linux", "apt") => "/usr/bin/apt-get",
            _ => return Some(64),
        };
        let plan = match crate::operations::plan(&crate::operations::Request {
            manager: args[2].clone(),
            package: args[4].clone(),
            action,
        }) {
            Ok(p) => p,
            Err(_) => return Some(64),
        };
        // Check canonical executable and each ancestor against non-root writes.
        let canonical = match std::fs::canonicalize(target) {
            Ok(p) => p,
            Err(_) => return Some(69),
        };
        for path in canonical.ancestors() {
            match path.metadata() {
                Ok(m) if m.uid() == 0 && m.mode() & 0o022 == 0 => (),
                _ => return Some(77),
            }
        }
        let error = std::process::Command::new(canonical)
            .args(plan.args)
            .stdin(std::process::Stdio::null())
            .env_clear()
            .env(
                "PATH",
                "/usr/bin:/bin:/usr/sbin:/sbin:/opt/local/bin:/opt/local/sbin",
            )
            .env(
                "HOME",
                if cfg!(target_os = "macos") {
                    "/var/root"
                } else {
                    "/root"
                },
            )
            .env("LC_ALL", "C")
            .env("TERM", "dumb")
            .env("DEBIAN_FRONTEND", "noninteractive")
            .exec();
        let _ = error;
        Some(70)
    }
    #[cfg(not(unix))]
    {
        Some(69)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    struct Store;
    impl CredentialStore for Store {
        fn load(&self) -> Result<Secret, String> {
            Ok(Zeroizing::new("saved-test-value".into()))
        }
        fn save(&self, _: &str) -> Result<(), String> {
            panic!("resolution must not persist")
        }
        fn delete(&self) -> Result<(), String> {
            Ok(())
        }
    }
    #[test]
    fn consent_and_secret_source_are_enforced() {
        assert!(resolve(
            Authorization {
                password: Some("test-value".into()),
                remember: true,
                ..Default::default()
            },
            &Store
        )
        .is_err());
        assert!(resolve(
            Authorization {
                password: Some("test-value".into()),
                use_saved: true,
                ..Default::default()
            },
            &Store
        )
        .is_err());
        assert_eq!(
            &*resolve(
                Authorization {
                    use_saved: true,
                    password: None,
                    ..Default::default()
                },
                &Store
            )
            .unwrap()
            .password,
            "saved-test-value"
        );
        for password in ["", "one\ntwo", "one\0two"] {
            assert!(resolve(
                Authorization {
                    password: Some(password.into()),
                    ..Default::default()
                },
                &Store
            )
            .is_err());
        }
    }
    #[test]
    fn root_helper_rejects_unreviewed_requests() {
        assert!(privileged_entry(&["app".into()]).is_none());
        assert_ne!(
            privileged_entry(&[
                "app".into(),
                "--ipak-privileged-operation".into(),
                "shell".into(),
                "install".into(),
                "jq".into()
            ]),
            Some(0)
        );
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    #[ignore = "requires an unlocked OS test credential store; never uses real credentials"]
    fn os_credential_store_round_trip() {
        let store = OsCredentialStore {
            service: format!(
                "io.github.khojimatov14.ipak.test.{}.{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ),
        };
        store
            .save("ipak-nonsecret-integration-fixture")
            .expect("OS test credential write failed");
        let loaded = store.load();
        let deleted = store.delete();
        assert_eq!(
            &*loaded.expect("OS test credential read failed"),
            "ipak-nonsecret-integration-fixture"
        );
        deleted.expect("OS test credential cleanup failed");
        assert!(store.load().is_err());
    }
}
