pub mod http;
pub mod logos;

use serde_json::Value;
use std::collections::BTreeMap;

/// The config key the official dashboard sets to restart a station.
const RESTART_KEY: &str = "config.manualResetTrigger";

/// Calls Rust refuses whatever the pack asks, checked before any key is read.
/// `apiKeys.*` would hand a pack a raw key. The rest are the additional options
/// (delete fleet, delete or move station, restart), which only the settings window turns on.
/// `additional_options` is asked only for those, so ordinary calls do not read the settings file.
pub fn refused(
    endpoint_id: &str,
    body: Option<&Value>,
    additional_options: impl FnOnce() -> bool,
) -> Result<(), String> {
    if endpoint_id.starts_with("apiKeys.") {
        return Err("API keys are managed in the app's key window, not by UI packs.".into());
    }
    let has = |path: &str| body.is_some_and(|b| has_path(b, path));
    // The delete routes take a JSON array of key names.
    let names_restart = || {
        body.and_then(Value::as_array).is_some_and(|keys| {
            keys.iter().any(|k| {
                k.as_str()
                    .is_some_and(|k| k.eq_ignore_ascii_case(RESTART_KEY))
            })
        })
    };
    let risky = match endpoint_id {
        "fleet.delete" | "station.delete" => true,
        "station.update" => has("fleet_id"), // a move to another fleet
        // The official restart sets RESTART_KEY on the station. Fleet and event config reach the
        // station too, so they are locked the same way, as are event bodies that could carry config.
        "station.config.set"
        | "fleet.config.set"
        | "fleetEvents.config.set"
        | "fleetEvents.create"
        | "fleetEvents.update" => has(RESTART_KEY),
        // Defensive: deleting the key is not known to restart anything, but it touches the trigger.
        "station.config.delete" | "fleet.config.delete" | "fleetEvents.config.delete" => {
            names_restart()
        }
        _ => false,
    };
    if risky && !additional_options() {
        return Err("Turn on the additional options in Settings to do this.".into());
    }
    Ok(())
}

/// Whether `value` holds the dotted `path`, ignoring case, written flat (`"a.b"`), nested
/// (`{"a": {"b"}}`) or mixed, in case the API accepts more than one form.
fn has_path(value: &Value, path: &str) -> bool {
    let Some(map) = value.as_object() else {
        return false;
    };
    map.iter().any(|(key, inner)| {
        key.eq_ignore_ascii_case(path)
            || path
                .get(..key.len())
                .is_some_and(|head| head.eq_ignore_ascii_case(key))
                && path[key.len()..]
                    .strip_prefix('.')
                    .is_some_and(|rest| has_path(inner, rest))
    })
}

/// Path and query values as text. A null value means "not given" and is left out.
pub fn text_params(params: BTreeMap<String, Value>) -> Result<BTreeMap<String, String>, String> {
    let mut args = BTreeMap::new();
    for (name, value) in params {
        let value = match value {
            Value::Null => continue,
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
    Ok(args)
}
