pub fn install_url(manager: &str) -> Result<&'static str, String> {
    match manager {
        "homebrew" => Ok("https://brew.sh/"),
        "macports" => Ok("https://www.macports.org/install.php"),
        "apt" => Ok("https://documentation.ubuntu.com/server/how-to/software/package-management/"),
        "winget" => Ok("https://learn.microsoft.com/en-us/windows/package-manager/winget/"),
        "pip" => Ok("https://pip.pypa.io/en/stable/installation/"),
        _ => Err("Unknown package manager".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installation_links_are_fixed_official_https_destinations() {
        for manager in ["homebrew", "macports", "apt", "winget", "pip"] {
            assert!(install_url(manager).unwrap().starts_with("https://"));
        }
        assert!(install_url("https://example.com").is_err());
        assert!(install_url("macports;whoami").is_err());
    }
}
