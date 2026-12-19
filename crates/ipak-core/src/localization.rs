//! Native descriptions share the same offline JSON files as React.
//! Translations are text only; argument plans and authorization rules remain fixed.
include!(concat!(env!("OUT_DIR"), "/languages.rs"));

pub fn supported(code: &str) -> bool {
    LANGUAGES.iter().any(|(language, _)| *language == code)
}
pub fn text(code: &str, key: &str) -> String {
    let read = |language: &str| {
        let (_, json) = LANGUAGES
            .iter()
            .find(|(candidate, _)| *candidate == language)?;
        let object: serde_json::Value = serde_json::from_str(json).ok()?;
        object.get(key)?.as_str().map(str::to_owned)
    };
    read(code)
        .or_else(|| read("en"))
        .unwrap_or_else(|| key.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_descriptions_use_bundled_translations_and_english_fallback() {
        assert!(supported("en") && supported("uz"));
        assert_eq!(
            text("uz", "native.projectPicker.title"),
            "Python loyihasini tanlang"
        );
        assert_eq!(
            text("unavailable", "native.projectPicker.title"),
            "Choose a Python project"
        );
        assert!(text("uz", "native.authorization.prompt").contains("özgariş"));
    }
}
