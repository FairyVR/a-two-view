fn main() {
    // Listing the commands here turns on Tauri's access control for them: a window can
    // only call a command that a file in capabilities/ grants to it. Keep this list in
    // step with `generate_handler!` in src/main.rs (the tests fail if one is missing).
    let commands = tauri_build::AppManifest::new().commands(&[
        "registry_list",
        "endpoint_call",
        "fleet_logo",
        "credentials_list",
        "credentials_manage",
        "credential_add",
        "credential_remove",
        "settings_get",
        "settings_update",
        "ui_packs_list",
        "settings_open",
        "dashboard_open",
        "options_set",
        "data_report",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("tauri build failed");
}
