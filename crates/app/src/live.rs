//! Live check of the registry's GET routes with the first API key stored in the app.
//!
//! `cargo test -p a2view -- --ignored live_get_routes --nocapture`
//!
//! Needs the network and a key added through the app. It sends GET requests only, so it
//! cannot change anything. It prints each route's status and writes the SHAPE of each answer
//! (field names and value types, never values) to `target/live-shapes.json`, so nothing
//! private ends up in the output. Ids found in one answer feed the routes that need them.

use crate::{http, store};
use a2view_core::{DEFAULT_BASE_URL, registry};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::path::PathBuf;

/// The field in an answer that holds each path param.
const IDS: [(&str, &str); 7] = [
    ("fleetId", "fleet_id"),
    ("stationId", "station_id"),
    ("userId", "user_id"),
    ("roleId", "role_id"),
    ("eventId", "event_id"),
    ("banId", "ban_id"),
    ("reportId", "report_id"),
];

/// Query values that make an answer include the parts the pages read.
fn extra_query(id: &str) -> &'static [(&'static str, &'static str)] {
    match id {
        "fleet.list" => &[
            ("include_stations", "true"),
            ("include_config", "true"),
            ("include_offline_fleets", "true"),
        ],
        "player.listByFleet" => &[("include_roles", "true"), ("page_size", "5")],
        "moderation.bans" | "player.bans" => {
            &[("include_revoked", "true"), ("include_expired", "true")]
        }
        "events.fleet" | "events.station" => &[("page_size", "5")],
        "fleetEvents.list" => &[("get_past_events", "true"), ("limit", "20")],
        "reports.list" | "reports.byUser" | "reports.againstUser" => &[("limit", "5")],
        "user.list" => &[("page_size", "2")],
        _ => &[],
    }
}

/// Field names and value types of an answer, without its values. Lists show their first item.
fn shape(value: &Value, depth: usize) -> Value {
    match value {
        Value::Null => json!("null"),
        Value::Bool(_) => json!("bool"),
        Value::Number(_) => json!("number"),
        Value::String(_) => json!("string"),
        Value::Array(items) if depth > 5 => json!(format!("[{} items]", items.len())),
        Value::Array(items) => items
            .first()
            .map_or(json!([]), |first| json!([shape(first, depth + 1)])),
        Value::Object(_) if depth > 5 => json!("{…}"),
        Value::Object(map) => Value::Object(
            map.iter()
                .map(|(k, v)| (k.clone(), shape(v, depth + 1)))
                .collect(),
        ),
    }
}

/// Remembers the first id of each kind seen anywhere in an answer.
fn collect_ids(value: &Value, ids: &mut BTreeMap<String, String>) {
    match value {
        Value::Object(map) => {
            for (param, field) in IDS {
                if let Some(Value::String(id)) = map.get(field) {
                    ids.entry(param.to_string()).or_insert_with(|| id.clone());
                }
            }
            map.values().for_each(|v| collect_ids(v, ids));
        }
        Value::Array(items) => items.iter().for_each(|v| collect_ids(v, ids)),
        _ => {}
    }
}

fn index_path() -> PathBuf {
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(std::env::var_os("HOME").expect("HOME is set")).join(".config")
        });
    config.join("io.github.fairyvr.a2view/credentials.json")
}

#[tokio::test]
#[ignore]
async fn live_get_routes() {
    let key = store::secret_for(&index_path(), None).expect("add an API key in the app first");
    let client = http::client();
    let mut ids = BTreeMap::new();

    // fleet.list shows every public fleet, but a key only has rights on some. Use the first
    // fleet that fleet.get answers, preferring one with stations so station routes can run.
    let list = a2view_core::find("fleet.list").unwrap();
    let get = a2view_core::find("fleet.get").unwrap();
    let (mut tried, mut chosen) = (0, None::<Value>);
    'pages: for page in 1..=20 {
        let mut args: BTreeMap<String, String> = extra_query("fleet.list")
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        args.insert("page_size".into(), "64".into());
        args.insert("page".into(), page.to_string());
        let listed = http::call(&client, DEFAULT_BASE_URL, list, Some(&key), &args, None)
            .await
            .unwrap();
        assert!(listed.ok, "fleet.list answered {}", listed.status);
        let items = listed.data["items"].as_array().cloned().unwrap_or_default();
        for fleet in &items {
            let Some(id) = fleet["fleet_id"].as_str() else {
                continue;
            };
            tried += 1;
            let probe = BTreeMap::from([("fleetId".to_string(), id.to_string())]);
            let answer = http::call(&client, DEFAULT_BASE_URL, get, Some(&key), &probe, None)
                .await
                .unwrap();
            if answer.ok {
                let has_stations = fleet["stations"].as_array().is_some_and(|s| !s.is_empty());
                if chosen.is_none() || has_stations {
                    chosen = Some(fleet.clone());
                }
                if has_stations {
                    break 'pages;
                }
            }
        }
        if listed.data["page"]["pages"]
            .as_u64()
            .is_none_or(|pages| page as u64 >= pages)
        {
            break;
        }
    }
    println!(
        "tried {tried} fleets; using {}",
        if chosen.is_some() {
            "one this key can read"
        } else {
            "none"
        }
    );
    if let Some(fleet) = &chosen {
        collect_ids(fleet, &mut ids);
    }

    let mut shapes = Map::new();
    let mut pending: Vec<_> = registry().iter().filter(|e| e.method == "GET").collect();
    // Two passes: a route that needs an id another route finds is retried after that one.
    for _ in 0..2 {
        let mut later = Vec::new();
        for endpoint in pending {
            assert_eq!(endpoint.method, "GET", "the live check only ever reads");
            let needs: Vec<_> = endpoint
                .params
                .iter()
                .filter(|p| p.required)
                .map(|p| p.name.as_str())
                .collect();
            if let Some(missing) = needs
                .iter()
                .find(|n| !ids.contains_key(**n) && **n != "fleetId")
            {
                later.push((endpoint, missing.to_string()));
                continue;
            }
            let mut args: BTreeMap<String, String> = extra_query(&endpoint.id)
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect();
            for name in needs {
                // Leaderboard challenges live under the pseudo-fleet "global".
                let value = if endpoint.id.starts_with("challenges.") && name == "fleetId" {
                    "global"
                } else {
                    &ids[name]
                };
                args.insert(name.to_string(), value.to_string());
            }
            match http::call(&client, DEFAULT_BASE_URL, endpoint, Some(&key), &args, None).await {
                Ok(result) => {
                    let note = result
                        .data
                        .get("error_name")
                        .or(result.data.get("detail"))
                        .and_then(Value::as_str);
                    println!(
                        "{:28} {} {}",
                        endpoint.id,
                        result.status,
                        if result.ok { "" } else { note.unwrap_or("") }
                    );
                    if result.ok {
                        collect_ids(&result.data, &mut ids);
                    }
                    shapes.insert(
                        endpoint.id.clone(),
                        json!({ "status": result.status, "shape": shape(&result.data, 0) }),
                    );
                }
                Err(e) => println!("{:28} request failed: {e}", endpoint.id),
            }
        }
        pending = later.iter().map(|(e, _)| *e).collect();
        if pending.is_empty() {
            break;
        }
        if later.len() == pending.len() && later.iter().all(|(_, m)| !ids.contains_key(m)) {
            for (endpoint, missing) in &later {
                println!("{:28} skipped: no {missing} found", endpoint.id);
            }
            break;
        }
    }

    let out = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/live-shapes.json");
    std::fs::write(&out, serde_json::to_string_pretty(&shapes).unwrap()).unwrap();
    println!("shapes written to {}", out.display());
}
