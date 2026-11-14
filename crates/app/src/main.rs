//! A-Two-View desktop shell.
//!
//! The window shows a UI pack (a folder under `ui/`). Packs reach this process only through
//! the commands below, and only the ones `capabilities/pack.json` grants. See `ui/README.md`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod http;
#[cfg(test)]
mod live;
mod logos;
mod store;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder};

/// Version of the command contract UI packs are written against.
const CONTRACT: u32 = 1;
const DEFAULT_PACK: &str = "classic";
const DASHBOARD_URL: &str = "https://dashboard.oriondrift.net";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Pack {
    /// The folder name under `ui/`.
    #[serde(skip_deserializing)]
    id: String,
    name: String,
    description: String,
    contract: u32,
}

/// Every folder in the bundled UI that has a `pack.json`.
fn packs<R: Runtime>(app: &AppHandle<R>) -> Vec<Pack> {
    let assets = app.asset_resolver();
    let mut packs: Vec<Pack> = assets
        .iter()
        .filter_map(|(path, _)| {
            let id = path.strip_prefix('/')?.strip_suffix("/pack.json")?;
            let valid = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-';
            if id.is_empty() || !id.bytes().all(valid) {
                return None;
            }
            let manifest = assets.get(path.to_string())?;
            let mut pack: Pack = serde_json::from_slice(&manifest.bytes).ok()?;
            pack.id = id.to_string();
            Some(pack)
        })
        .collect();
    packs.sort_by(|a, b| a.id.cmp(&b.id));
    packs
}

fn config_file<R: Runtime>(app: &AppHandle<R>, name: &str) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(name))
}

/// A missing or unreadable settings file must not stop the app from opening.
fn load_settings<R: Runtime>(app: &AppHandle<R>) -> store::Settings {
    config_file(app, "settings.json")
        .and_then(|path| store::read(&path))
        .unwrap_or_default()
}

/// Keyring calls block on D-Bus, so they stay off the async runtime's worker threads.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

/// Focus the window with this label, or create it.
fn open_window<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    url: WebviewUrl,
    title: &str,
    size: (f64, f64),
) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(label) {
        return window.set_focus().map_err(|e| e.to_string());
    }
    let bundled = matches!(url, WebviewUrl::App(_));
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(title)
        .inner_size(size.0, size.1);
    if bundled {
        builder = builder.on_navigation(is_app_url);
    }
    builder.build().map(|_| ()).map_err(|e| e.to_string())
}

/// True for pages served from the app bundle. Windows showing bundled pages may only
/// navigate to these: otherwise a pack could send data out by navigating to
/// `https://elsewhere/?data=...`, which the content security policy does not stop.
fn is_app_url(url: &tauri::Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true, // Linux and macOS
        ("http" | "https", Some("tauri.localhost")) => true, // Windows
        _ => false,
    }
}

// ── Commands for UI packs (capabilities/pack.json) ─────────────────────────────────

#[tauri::command]
fn registry_list() -> &'static [a2view_core::Endpoint] {
    a2view_core::registry()
}

#[tauri::command]
async fn endpoint_call<R: Runtime>(
    app: AppHandle<R>,
    client: State<'_, reqwest::Client>,
    logos: State<'_, logos::Logos>,
    endpoint_id: String,
    credential_id: Option<String>,
    params: Option<BTreeMap<String, Value>>,
    body: Option<Value>,
) -> Result<http::CallResult, String> {
    let endpoint = a2view_core::find(&endpoint_id)
        .ok_or_else(|| format!("unknown endpoint {endpoint_id:?}"))?;

    let mut args = BTreeMap::new();
    for (name, value) in params.unwrap_or_default() {
        let value = match value {
            Value::String(s) => s,
            Value::Number(n) => n.to_string(),
            Value::Bool(b) => b.to_string(),
            other => {
                return Err(format!(
                    "param {name:?} must be text, a number or a boolean, got {other}"
                ));
            }
        };
        args.insert(name, value);
    }

    let key = if endpoint.requires_auth {
        let index = config_file(&app, "credentials.json")?;
        Some(blocking(move || store::secret_for(&index, credential_id.as_deref())).await?)
    } else {
        None
    };
    // The base URL is fixed on purpose: if a pack could change it, it could send the key anywhere.
    let base = a2view_core::DEFAULT_BASE_URL;
    let result = http::call(
        &client,
        base,
        endpoint,
        key.as_deref(),
        &args,
        body.as_ref(),
    )
    .await?;
    if result.ok {
        logos.learn(&result.data);
    }
    Ok(result)
}

/// A fleet's logo as a data: URL, or null. Only fleets already seen in an API answer have one.
#[tauri::command]
async fn fleet_logo(
    logos: State<'_, logos::Logos>,
    fleet_id: String,
) -> Result<Option<String>, String> {
    Ok(logos.get(&fleet_id).await)
}

#[tauri::command]
fn credentials_list<R: Runtime>(app: AppHandle<R>) -> Result<Vec<store::Credential>, String> {
    store::read(&config_file(&app, "credentials.json")?)
}

/// Opens the app-owned key window. Packs cannot add or remove keys themselves.
// async: creating a window from a sync command deadlocks on Windows.
#[tauri::command]
async fn credentials_manage<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let url = WebviewUrl::App("_app/keys.html".into());
    open_window(&app, "keys", url, "API keys", (520.0, 600.0))
}

#[tauri::command]
fn settings_get<R: Runtime>(app: AppHandle<R>) -> store::Settings {
    load_settings(&app)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SettingsPatch {
    ui_pack: Option<String>,
}

/// Switching `uiPack` reloads the main window into that pack.
#[tauri::command]
fn settings_update<R: Runtime>(
    app: AppHandle<R>,
    patch: SettingsPatch,
) -> Result<store::Settings, String> {
    let mut settings = load_settings(&app);
    let Some(id) = patch.ui_pack.filter(|id| *id != settings.ui_pack) else {
        return Ok(settings);
    };
    let pack = packs(&app)
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| format!("unknown UI pack {id:?}"))?;
    if pack.contract != CONTRACT {
        return Err(format!(
            "UI pack {id:?} was written for contract {}, this app provides {CONTRACT}",
            pack.contract
        ));
    }
    settings.ui_pack = id;
    store::write(&config_file(&app, "settings.json")?, &settings)?;

    if let Some(main) = app.get_webview_window("main") {
        let mut url = main.url().map_err(|e| e.to_string())?;
        url.set_path(&format!("/{}/index.html", settings.ui_pack));
        url.set_query(None);
        url.set_fragment(None);
        main.navigate(url).map_err(|e| e.to_string())?;
    }
    Ok(settings)
}

#[tauri::command]
fn ui_packs_list<R: Runtime>(app: AppHandle<R>) -> Vec<Pack> {
    packs(&app)
}

/// Opens the official dashboard in its own window. That window loads a remote page, so
/// Tauri gives it no access to any command here.
/// Opens the app-owned settings window (official dashboard, API keys, UI, additional options).
#[tauri::command]
async fn settings_open<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let url = WebviewUrl::App("_app/settings.html".into());
    open_window(&app, "settings", url, "A-Two-View settings", (480.0, 560.0))
}

#[tauri::command]
async fn dashboard_open<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let url = WebviewUrl::External(DASHBOARD_URL.parse().expect("constant URL is valid"));
    open_window(
        &app,
        "dashboard",
        url,
        "Orion Drift Dashboard",
        (1280.0, 800.0),
    )
}

// ── Commands for the app-owned settings window only (capabilities/settings.json) ────

/// Turns the additional options on or off and reloads the main window so the pack sees it.
/// Only the settings window may call this: a pack must not switch it on by itself.
#[tauri::command]
fn options_set<R: Runtime>(
    app: AppHandle<R>,
    additional_options: bool,
) -> Result<store::Settings, String> {
    let mut settings = load_settings(&app);
    settings.additional_options = additional_options;
    store::write(&config_file(&app, "settings.json")?, &settings)?;
    if let Some(main) = app.get_webview_window("main") {
        main.eval("location.reload()").map_err(|e| e.to_string())?;
    }
    Ok(settings)
}

// ── Commands for the app-owned key window only (capabilities/keys.json) ─────────────

#[tauri::command]
async fn credential_add<R: Runtime>(
    app: AppHandle<R>,
    label: String,
    key: String,
) -> Result<store::Credential, String> {
    let index = config_file(&app, "credentials.json")?;
    blocking(move || store::add_credential(&index, &label, &key)).await
}

#[tauri::command]
async fn credential_remove<R: Runtime>(app: AppHandle<R>, id: String) -> Result<(), String> {
    let index = config_file(&app, "credentials.json")?;
    blocking(move || store::remove_credential(&index, &id)).await
}

/// Everything except the window, so tests can build the same app on a mock runtime.
/// Keep the command list in step with build.rs.
fn builder<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .manage(http::client())
        .manage(logos::Logos::new())
        .invoke_handler(tauri::generate_handler![
            registry_list,
            endpoint_call,
            fleet_logo,
            credentials_list,
            credentials_manage,
            credential_add,
            credential_remove,
            settings_get,
            settings_update,
            ui_packs_list,
            settings_open,
            dashboard_open,
            options_set,
        ])
}

fn main() {
    builder(tauri::Builder::default())
        .setup(|app| {
            let handle = app.handle();
            let wanted = load_settings(handle).ui_pack;
            // A saved pack that no longer ships must not leave a blank window.
            let known = packs(handle)
                .iter()
                .any(|p| p.id == wanted && p.contract == CONTRACT);
            let pack = if known {
                wanted
            } else {
                DEFAULT_PACK.to_string()
            };
            let url = WebviewUrl::App(format!("{pack}/index.html").into());
            WebviewWindowBuilder::new(app, "main", url)
                .title("A-Two-View")
                .inner_size(1280.0, 800.0)
                .min_inner_size(640.0, 480.0)
                .on_navigation(is_app_url)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start A-Two-View");
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::{CallbackFn, InvokeBody};
    use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder};
    use tauri::webview::InvokeRequest;
    use tauri::{App, WebviewWindow};

    const LOCAL: &str = "tauri://localhost";

    fn app() -> App<MockRuntime> {
        builder(mock_builder())
            .build(tauri::generate_context!())
            .unwrap()
    }

    fn window(app: &App<MockRuntime>, label: &str) -> WebviewWindow<MockRuntime> {
        WebviewWindowBuilder::new(app, label, Default::default())
            .build()
            .unwrap()
    }

    /// Invoke a command with no arguments as if the page at `url` in `window` called it.
    fn invoke(window: &WebviewWindow<MockRuntime>, cmd: &str, url: &str) -> Result<Value, String> {
        let request = InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: url.parse().unwrap(),
            body: InvokeBody::default(),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        get_ipc_response(window, request)
            .map(|body| body.deserialize::<Value>().unwrap())
            .map_err(|e| e.to_string())
    }

    fn denied(result: Result<Value, String>) -> bool {
        matches!(&result, Err(e) if e.contains("not allowed"))
    }

    /// Invoke a command with JSON arguments from the bundled page in `window`.
    fn invoke_with(
        window: &WebviewWindow<MockRuntime>,
        cmd: &str,
        args: Value,
    ) -> Result<Value, String> {
        let request = InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: LOCAL.parse().unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        get_ipc_response(window, request)
            .map(|body| body.deserialize::<Value>().unwrap())
            .map_err(|e| e.to_string())
    }

    /// The command names between `start` and the next `]` in `src`, quoted or not.
    fn names_after(src: &str, start: &str) -> std::collections::BTreeSet<String> {
        src.split_once(start)
            .unwrap_or_else(|| panic!("{start} not found"))
            .1
            .split(']')
            .next()
            .unwrap()
            .split(',')
            .map(|s| s.trim().trim_matches('"').to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }

    fn all_commands() -> std::collections::BTreeSet<String> {
        names_after(include_str!("../build.rs"), ".commands(&[")
    }

    /// A command missing from build.rs escapes access control, so the two lists must agree,
    /// and every capability must grant only commands that exist.
    #[test]
    fn command_lists_and_capabilities_agree() {
        let handled = names_after(include_str!("main.rs"), "generate_handler![");
        assert_eq!(handled, all_commands(), "generate_handler! vs build.rs");

        let mut granted = std::collections::BTreeSet::new();
        for file in [
            include_str!("../capabilities/pack.json"),
            include_str!("../capabilities/keys.json"),
            include_str!("../capabilities/settings.json"),
        ] {
            let capability: Value = serde_json::from_str(file).unwrap();
            for permission in capability["permissions"].as_array().unwrap() {
                let name = permission.as_str().unwrap();
                let command = name.strip_prefix("allow-").unwrap().replace('-', "_");
                assert!(handled.contains(&command), "{name} grants no command");
                granted.insert(command);
            }
        }
        assert_eq!(granted, handled, "a command no window may call");
    }

    #[test]
    fn the_dashboard_window_can_call_no_command_at_all() {
        let app = app();
        let dashboard = window(&app, "dashboard");
        for cmd in all_commands() {
            assert!(denied(invoke(&dashboard, &cmd, DASHBOARD_URL)), "{cmd}");
            assert!(denied(invoke(&dashboard, &cmd, LOCAL)), "{cmd}");
        }
    }

    /// settings_update is a pack command; only options_set may change the additional options.
    #[test]
    fn packs_cannot_turn_on_additional_options_through_settings_update() {
        let app = app();
        let main = window(&app, "main");
        let result = invoke_with(
            &main,
            "settings_update",
            serde_json::json!({ "patch": { "additionalOptions": true } }),
        );
        assert!(result.is_err() && !denied(result.clone()), "{result:?}");
        let result = invoke_with(
            &main,
            "settings_update",
            serde_json::json!({ "patch": { "uiPack": "no-such-pack" } }),
        );
        assert!(
            matches!(&result, Err(e) if e.contains("unknown UI pack")),
            "{result:?}"
        );
    }

    /// These fail before any key is read or request is sent.
    #[test]
    fn endpoint_call_refuses_unknown_endpoints_and_odd_params() {
        let app = app();
        let main = window(&app, "main");
        let result = invoke_with(
            &main,
            "endpoint_call",
            serde_json::json!({ "endpointId": "no.such" }),
        );
        assert!(
            matches!(&result, Err(e) if e.contains("unknown endpoint")),
            "{result:?}"
        );
        for odd in [
            Value::Null,
            serde_json::json!([1]),
            serde_json::json!({ "a": 1 }),
        ] {
            let result = invoke_with(
                &main,
                "endpoint_call",
                serde_json::json!({ "endpointId": "fleet.get", "params": { "fleetId": odd } }),
            );
            assert!(
                matches!(&result, Err(e) if e.contains("must be text")),
                "{result:?}"
            );
        }
    }

    #[test]
    fn bundled_windows_may_only_navigate_inside_the_bundle() {
        let url = |s: &str| s.parse::<tauri::Url>().unwrap();
        assert!(is_app_url(&url("tauri://localhost/classic/index.html")));
        assert!(is_app_url(&url(
            "http://tauri.localhost/explorer/index.html"
        )));
        for outside in [
            "https://evil.example/?data=fleets",
            "https://tauri.localhost.evil.example/",
            "tauri://evil.example/",
            "https://dashboard.oriondrift.net/",
            "file:///etc/passwd",
            "data:text/html,hi",
        ] {
            assert!(!is_app_url(&url(outside)), "{outside}");
        }
    }

    #[test]
    fn packs_can_read_the_registry_and_the_pack_list() {
        let app = app();
        let main = window(&app, "main");

        let registry = invoke(&main, "registry_list", LOCAL).unwrap();
        assert_eq!(
            registry.as_array().unwrap().len(),
            a2view_core::registry().len()
        );

        let packs = invoke(&main, "ui_packs_list", LOCAL).unwrap();
        let packs = packs.as_array().unwrap();
        assert!(
            packs.iter().any(|p| p["id"] == DEFAULT_PACK),
            "no default pack in {packs:?}"
        );
        for pack in packs {
            assert_eq!(pack["contract"], CONTRACT, "{pack}");
        }

        // Allowed, so it gets as far as asking for its missing fleet id.
        assert!(!denied(invoke(&main, "fleet_logo", LOCAL)));
    }

    #[test]
    fn packs_cannot_add_or_remove_keys() {
        let app = app();
        let main = window(&app, "main");
        assert!(denied(invoke(&main, "credential_add", LOCAL)));
        assert!(denied(invoke(&main, "credential_remove", LOCAL)));

        // The key window gets past access control and fails on its missing arguments instead.
        let keys = window(&app, "keys");
        let result = invoke(&keys, "credential_add", LOCAL);
        assert!(result.is_err() && !denied(result.clone()), "{result:?}");
    }

    #[test]
    fn only_the_settings_window_can_turn_on_additional_options() {
        let app = app();
        let main = window(&app, "main");
        let settings = window(&app, "settings");
        assert!(denied(invoke(&main, "options_set", LOCAL)));
        assert!(!denied(invoke(&main, "settings_open", LOCAL)));
        let result = invoke(&settings, "options_set", LOCAL);
        assert!(result.is_err() && !denied(result.clone()), "{result:?}");
        assert!(denied(invoke(&settings, "endpoint_call", LOCAL)));
    }

    #[test]
    fn remote_pages_and_other_windows_can_call_nothing() {
        let app = app();
        let dashboard = window(&app, "dashboard");
        let main = window(&app, "main");
        for cmd in [
            "registry_list",
            "endpoint_call",
            "fleet_logo",
            "options_set",
            "credentials_list",
            "credential_add",
        ] {
            assert!(
                denied(invoke(&dashboard, cmd, DASHBOARD_URL)),
                "{cmd} from the dashboard"
            );
            assert!(
                denied(invoke(&dashboard, cmd, LOCAL)),
                "{cmd} from the dashboard window"
            );
            assert!(
                denied(invoke(&main, cmd, "https://evil.example")),
                "{cmd} from a remote page"
            );
        }
    }
}
