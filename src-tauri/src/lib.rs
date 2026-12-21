use tauri::Manager;
mod native_menu;
#[tauri::command]
fn open_manager_install(app: tauri::AppHandle, manager: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = ipak_core::managers::by_id(&manager)
        .ok_or("Unknown package manager")?
        .metadata()
        .install_url;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| "Could not open manager installation page".into())
}
#[tauri::command]
fn app_update_supported() -> bool {
    // Distribution packages are updated by their owning package manager.
    #[cfg(target_os = "linux")]
    return std::env::var_os("APPIMAGE").is_some();
    #[cfg(not(target_os = "linux"))]
    true
}
#[tauri::command]
fn app_update_platform() -> &'static str {
    std::env::consts::OS
}
#[tauri::command]
fn prepare_app_update(app: tauri::AppHandle, version: String) -> Result<(), String> {
    ipak_core::app_update_state::prepare(&db_path(&app)?, env!("CARGO_PKG_VERSION"), &version)
}
#[tauri::command]
fn get_app_update_attempt(
    app: tauri::AppHandle,
) -> Result<Option<ipak_core::app_update_state::Attempt>, String> {
    ipak_core::app_update_state::incomplete(&db_path(&app)?, env!("CARGO_PKG_VERSION"))
}
#[tauri::command]
fn clear_app_update_attempt(app: tauri::AppHandle) -> Result<(), String> {
    ipak_core::app_update_state::clear(&db_path(&app)?)
}
#[tauri::command]
fn open_app_releases(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(
            "https://github.com/Khojimatov14/iPak/releases/latest",
            None::<&str>,
        )
        .map_err(|_| "Could not open releases".into())
}
#[tauri::command]
fn open_issue_report(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = ipak_core::feedback::report_url(
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
    );
    app.opener().open_url(url, None::<&str>).map_err(|_| {
        "Could not open your browser. Visit github.com/Khojimatov14/iPak/issues.".into()
    })
}
#[tauri::command]
fn open_sponsor_page(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url("https://github.com/sponsors/Khojimatov14", None::<&str>)
        .map_err(|_| "Could not open sponsor page".into())
}
#[tauri::command]
fn open_translation_guide(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(
            "https://github.com/Khojimatov14/iPak/blob/main/docs/TRANSLATING.md",
            None::<&str>,
        )
        .map_err(|_| "Could not open translation guide".into())
}
#[tauri::command]
fn set_ui_language(
    app: tauri::AppHandle,
    engine: tauri::State<'_, ipak_core::operations::Engine>,
    language: String,
) {
    engine.set_language(if ipak_core::localization::supported(&language) {
        &language
    } else {
        "en"
    });
    native_menu::set_language(&app, &engine.language());
}
#[tauri::command]
async fn get_dashboard(app: tauri::AppHandle) -> Result<ipak_core::Dashboard, String> {
    Ok(ipak_core::dashboard_with_store(store_enabled(&app)?).await)
}
fn store_enabled(app: &tauri::AppHandle) -> Result<bool, String> {
    if !cfg!(windows) {
        return Ok(false);
    }
    Ok(ipak_core::windows_store::load(&db_path(app)?)?
        == ipak_core::windows_store::Decision::Accepted)
}
#[tauri::command]
fn get_windows_store_status(
    app: tauri::AppHandle,
) -> Result<ipak_core::windows_store::Status, String> {
    Ok(ipak_core::windows_store::Status {
        supported: cfg!(windows),
        decision: if cfg!(windows) {
            ipak_core::windows_store::load(&db_path(&app)?)?
        } else {
            ipak_core::windows_store::Decision::Unknown
        },
    })
}
#[tauri::command]
async fn set_windows_store_consent(
    app: tauri::AppHandle,
    consent: tauri::State<'_, ipak_core::windows_store::Consent>,
    accept: bool,
) -> Result<ipak_core::windows_store::Status, String> {
    let decision = consent.choose(&db_path(&app)?, accept).await?;
    Ok(ipak_core::windows_store::Status {
        supported: true,
        decision,
    })
}
#[tauri::command]
fn open_windows_store_terms(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(ipak_core::windows_store::TERMS_URL, None::<&str>)
        .map_err(|_| "Could not open Microsoft Store terms".into())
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
async fn load_workspace_storage(
    app: tauri::AppHandle,
) -> Result<std::collections::BTreeMap<String, String>, String> {
    let path = db_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || ipak_core::workspace_store::load(&path))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn save_workspace_value(
    app: tauri::AppHandle,
    key: String,
    value: String,
) -> Result<(), String> {
    let path = db_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        ipak_core::workspace_store::save(&path, &key, &value)
    })
    .await
    .map_err(|e| e.to_string())?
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
    app: tauri::AppHandle,
    engine: tauri::State<'_, ipak_core::operations::Engine>,
    request: ipak_core::operations::Request,
) -> Result<u64, String> {
    engine.start_with_store(request, store_enabled(&app)?)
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

#[tauri::command]
async fn select_project(
    app: tauri::AppHandle,
    projects: tauri::State<'_, ipak_core::projects::Projects>,
) -> Result<Option<ipak_core::projects::Project>, String> {
    use tauri_plugin_dialog::DialogExt;
    let language = app.state::<ipak_core::operations::Engine>().language();
    let path = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title(ipak_core::localization::text(
                &language,
                "native.projectPicker.title",
            ))
            .blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;
    path.map(|p| {
        p.into_path()
            .map_err(|e| e.to_string())
            .and_then(|p| projects.select(p))
    })
    .transpose()
}
#[tauri::command]
fn list_projects(
    projects: tauri::State<'_, ipak_core::projects::Projects>,
) -> Vec<ipak_core::projects::Project> {
    projects.list()
}
#[tauri::command]
fn get_project(
    projects: tauri::State<'_, ipak_core::projects::Projects>,
    id: String,
) -> Result<ipak_core::projects::Project, String> {
    projects.describe(&id)
}
#[tauri::command]
async fn get_environment_packages(
    projects: tauri::State<'_, ipak_core::projects::Projects>,
    id: String,
    check_updates: Option<bool>,
) -> Result<ipak_core::projects::Inventory, String> {
    projects.inventory(&id, check_updates.unwrap_or(true)).await
}
#[tauri::command]
async fn get_environment_outdated(
    projects: tauri::State<'_, ipak_core::projects::Projects>,
    id: String,
) -> Result<Vec<ipak_core::projects::Package>, String> {
    projects.outdated(&id).await
}
#[tauri::command]
async fn start_environment_change(
    projects: tauri::State<'_, ipak_core::projects::Projects>,
    engine: tauri::State<'_, ipak_core::operations::Engine>,
    change: ipak_core::projects::Change,
) -> Result<u64, String> {
    projects.start(&engine, change)
}
#[tauri::command]
fn disconnect_project(
    projects: tauri::State<'_, ipak_core::projects::Projects>,
    engine: tauri::State<'_, ipak_core::operations::Engine>,
    id: String,
) -> Result<(), String> {
    projects.disconnect(&id, &engine)
}
#[tauri::command]
async fn get_global_pip(
    outdated: Option<bool>,
) -> Result<ipak_core::managers::pip::GlobalPip, String> {
    ipak_core::managers::pip::inspect(outdated.unwrap_or(true)).await
}
#[tauri::command]
async fn get_manager_updates() -> Result<Vec<ipak_core::manager_updates::ManagerUpdate>, String> {
    Ok(ipak_core::manager_updates::check().await)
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
        .setup(|app| {
            app.manage(ipak_core::projects::Projects::open(&db_path(
                app.handle(),
            )?)?);
            native_menu::install(app)?;
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(ipak_core::operations::Engine::default())
        .manage(ipak_core::catalog::Catalog::new())
        .manage(ipak_core::windows_store::Consent::default())
        .invoke_handler(tauri::generate_handler![
            open_manager_install,
            get_windows_store_status,
            set_windows_store_consent,
            open_windows_store_terms,
            app_update_supported,
            app_update_platform,
            prepare_app_update,
            get_app_update_attempt,
            clear_app_update_attempt,
            open_app_releases,
            open_sponsor_page,
            open_translation_guide,
            set_ui_language,
            disconnect_project,
            get_global_pip,
            select_project,
            list_projects,
            get_project,
            get_environment_packages,
            get_environment_outdated,
            start_environment_change,
            get_manager_updates,
            open_issue_report,
            get_dashboard,
            get_preferences,
            load_workspace_storage,
            save_workspace_value,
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
