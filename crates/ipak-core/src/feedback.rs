//! The report action opens a fixed public form, never uploads logs or project data.
pub fn report_url(version: &str, os: &str, arch: &str) -> String {
    let platform = match (os, arch) {
        ("macos", "x86_64") => "macOS (Intel)",
        ("macos", "aarch64") => "macOS (Apple Silicon)",
        ("windows", "x86_64") => "Windows (x64)",
        ("windows", "aarch64") => "Windows (ARM64)",
        ("linux", "x86_64") => "Linux (x64)",
        ("linux", "aarch64") => "Linux (ARM64)",
        _ => "Other",
    };
    let mut url = reqwest::Url::parse("https://github.com/Khojimatov14/iPak/issues/new").unwrap();
    url.query_pairs_mut()
        .append_pair("template", "bug-report.yml")
        .append_pair("version", version)
        .append_pair("platform", platform);
    url.into()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reports_only_version_and_generic_platform_to_fixed_destination() {
        for (os, arch, expected) in [
            ("macos", "aarch64", "macOS (Apple Silicon)"),
            ("macos", "x86_64", "macOS (Intel)"),
            ("windows", "x86_64", "Windows (x64)"),
            ("linux", "x86_64", "Linux (x64)"),
        ] {
            let url = reqwest::Url::parse(&report_url("0.1.0-beta.1", os, arch)).unwrap();
            assert_eq!(url.host_str(), Some("github.com"));
            assert_eq!(url.path(), "/Khojimatov14/iPak/issues/new");
            let fields = url
                .query_pairs()
                .collect::<std::collections::HashMap<_, _>>();
            assert_eq!(fields.len(), 3);
            assert_eq!(fields["template"], "bug-report.yml");
            assert_eq!(fields["version"], "0.1.0-beta.1");
            assert_eq!(fields["platform"], expected);
        }
    }
}
