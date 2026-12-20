use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    Emitter, Manager,
};

pub struct NativeMenu {
    settings: MenuItem<tauri::Wry>,
    updates: MenuItem<tauri::Wry>,
}

pub fn install(app: &mut tauri::App) -> tauri::Result<()> {
    let menu = Menu::default(app.handle())?;
    let settings = MenuItem::with_id(app, "ipak-settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let updates = MenuItem::with_id(
        app,
        "ipak-check-updates",
        "Check for Updates…",
        true,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    #[cfg(target_os = "macos")]
    {
        if let Some(tauri::menu::MenuItemKind::Submenu(app_menu)) = menu.items()?.first() {
            app_menu.insert_items(&[&settings, &updates, &separator], 2)?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let app_menu = tauri::menu::Submenu::with_items(
            app,
            "iPak",
            true,
            &[&settings, &updates, &separator],
        )?;
        menu.insert(&app_menu, 0)?;
    }
    app.set_menu(menu)?;
    app.manage(NativeMenu { settings, updates });
    app.on_menu_event(|app, event| {
        let name = match event.id().as_ref() {
            "ipak-settings" => "ipak:settings",
            "ipak-check-updates" => "ipak:check-updates",
            _ => return,
        };
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.set_focus();
        }
        let _ = app.emit_to("main", name, ());
    });
    Ok(())
}

pub fn set_language(app: &tauri::AppHandle, language: &str) {
    if let Some(menu) = app.try_state::<NativeMenu>() {
        let _ = menu.settings.set_text(ipak_core::localization::text(
            language,
            "native.menu.settings",
        ));
        let _ = menu.updates.set_text(ipak_core::localization::text(
            language,
            "native.menu.checkUpdates",
        ));
    }
}
