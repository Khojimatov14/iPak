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
async fn search_packages(
    service: tauri::State<'_, ipak_core::catalog::Catalog>,
    query: String,
    manager: Option<String>,
) -> Result<ipak_core::catalog::SearchReport, String> {
    service.search(query, manager).await
}
#[tauri::command]
async fn get_updates(
    service: tauri::State<'_, ipak_core::catalog::Catalog>,
) -> Result<ipak_core::catalog::UpdateReport, String> {
    Ok(service.updates().await)
}
#[tauri::command]
async fn start_operation(
    engine: tauri::State<'_, ipak_core::operations::Engine>,
    request: ipak_core::operations::Request,
) -> Result<u64, String> {
    engine.start(request)
}
#[tauri::command]
fn get_operation(
    engine: tauri::State<'_, ipak_core::operations::Engine>,
) -> Option<ipak_core::operations::Summary> {
    engine.summary()
}
#[tauri::command]
fn cancel_operation(
    engine: tauri::State<'_, ipak_core::operations::Engine>,
    id: u64,
) -> Result<(), String> {
    engine.cancel(id)
}
#[tauri::command]
async fn forget_administrator_password() -> Result<(), String> {
    use ipak_core::authorization::CredentialStore;
    tauri::async_runtime::spawn_blocking(|| {
        ipak_core::authorization::OsCredentialStore::default().delete()
    })
    .await
    .map_err(|_| "Credential store failed".to_string())?
}
#[tauri::command]
fn get_admin_session(engine: tauri::State<'_, ipak_core::operations::Engine>) -> bool {
    engine.admin_session_active()
}
#[tauri::command]
async fn revoke_admin_session(
    engine: tauri::State<'_, ipak_core::operations::Engine>,
) -> Result<(), String> {
    engine.revoke_admin_session().await
}
fn close_session(app: &tauri::AppHandle) {
    let engine = app.state::<ipak_core::operations::Engine>().inner().clone();
    engine.shutdown();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while engine
            .snapshot()
            .is_some_and(|op| ["running", "cancelling"].contains(&op.status.as_str()))
        {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        let _ = engine.revoke_admin_session().await;
        app.exit(0);
    });
}
pub fn run() {
    tauri::Builder::default()
        .manage(ipak_core::operations::Engine::default())
        .manage(ipak_core::catalog::Catalog::new())
        .invoke_handler(tauri::generate_handler![
            get_dashboard,
            get_preferences,
            save_preferences,
            search_packages,
            get_updates,
            start_operation,
            get_operation,
            cancel_operation,
            forget_administrator_password,
            get_admin_session,
            revoke_admin_session
        ])
        .build(tauri::generate_context!())
        .expect("iPak desktop runtime failed")
        .run(|app, event| {
            let engine = app.state::<ipak_core::operations::Engine>();
            let active = engine.admin_session_active()
                || engine
                    .snapshot()
                    .is_some_and(|op| ["running", "cancelling"].contains(&op.status.as_str()));
            match event {
                tauri::RunEvent::ExitRequested { api, .. } if active => {
                    api.prevent_exit();
                    close_session(app);
                }
                tauri::RunEvent::WindowEvent {
                    event: tauri::WindowEvent::CloseRequested { api, .. },
                    ..
                } if active => {
                    api.prevent_close();
                    close_session(app);
                }
                _ => (),
            }
        });
}
