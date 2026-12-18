//! One-way cleanup for credentials saved by the retired password-input flow.
//! Production code can only delete this entry, never read or write passwords.
pub trait CredentialStore {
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
static STORE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn entry(service: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(service, "local-administrator")
        .map_err(|_| "OS credential store is unavailable".into())
}
impl CredentialStore for OsCredentialStore {
    fn delete(&self) -> Result<(), String> {
        let _lock = STORE_LOCK.lock().map_err(|_| "Credential store is busy")?;
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            match entry(&self.service)?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(_) => Err(
                    "Could not delete the legacy password. Unlock your OS keychain and retry."
                        .into(),
                ),
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        {
            Err("No legacy administrator password store is supported on this platform".into())
        }
    }
}
#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires an unlocked isolated OS test credential store"]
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
        let entry = entry(&store.service).unwrap();
        entry.set_password("nonsecret-legacy-test-fixture").unwrap();
        let loaded = entry.get_password();
        let removed = store.delete();
        assert_eq!(loaded.unwrap(), "nonsecret-legacy-test-fixture");
        removed.unwrap();
        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));
    }
}
