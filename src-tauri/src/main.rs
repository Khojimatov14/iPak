#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    if let Some(code) =
        ipak_core::authorization::privileged_entry(&std::env::args().collect::<Vec<_>>())
    {
        std::process::exit(code);
    }
    ipak_desktop_lib::run();
}
