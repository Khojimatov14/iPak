use tauri::Manager;
#[tauri::command]
async fn get_dashboard() -> Result<ipak_core::Dashboard, String> {
    Ok(ipak_core::dashboard().await)
}
fn db_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join("ipak.sqlite"))
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn get_preferences(app: tauri::AppHandle) -> Result<ipak_core::Preferences, String> {
    ipak_core::store::load(&db_path(&app)?)
}
#[tauri::command]
fn save_preferences(
    app: tauri::AppHandle,
    preferences: ipak_core::Preferences,
) -> Result<(), String> {
    ipak_core::store::save(&db_path(&app)?, &preferences)
}
#[tauri::command]
fn get_install_plan(manager: String, package: String) -> Result<ipak_core::InstallPlan, String> {
    ipak_core::install_plan(&manager, &package)
}
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_dashboard,
            get_preferences,
            save_preferences,
            get_install_plan
        ])
        .run(tauri::generate_context!())
        .expect("iPak desktop runtime failed");
}
