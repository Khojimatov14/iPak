#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    if let Some(code) =
        ipak_core::admin_session::broker_entry(&std::env::args().collect::<Vec<_>>())
    {
        std::process::exit(code);
    }
    ipak_desktop_lib::run();
}
