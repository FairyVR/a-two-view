//! Checks on `endpoints.json` beyond what `src/lib.rs` already tests, and URL building for
//! every route in it. Offline.

use a2view_core::{DEFAULT_BASE_URL, Endpoint, ParamIn, build_url, find, registry};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

fn path_tokens(e: &Endpoint) -> BTreeSet<&str> {
    e.path
        .split('/')
        .filter_map(|s| s.strip_prefix(':'))
        .collect()
}

#[test]
fn no_two_endpoints_share_a_route() {
    let mut seen = BTreeSet::new();
    for e in registry() {
        let shape: Vec<&str> = e
            .path
            .split('/')
            .map(|s| if s.starts_with(':') { ":" } else { s })
            .collect();
        assert!(
            seen.insert((e.method.clone(), shape.join("/"))),
            "{}: {} {} duplicates another route",
            e.id,
            e.method,
            e.path
        );
    }
}

#[test]
fn param_names_are_unique_and_paths_are_plain() {
    for e in registry() {
        let mut names = BTreeSet::new();
        for p in &e.params {
            assert!(names.insert(&p.name), "{}: param {} twice", e.id, p.name);
        }
        for segment in e.path.split('/').skip(1) {
            let plain = segment.strip_prefix(':').unwrap_or(segment);
            assert!(
                !plain.is_empty()
                    && plain
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)),
                "{}: odd path segment {segment:?}",
                e.id
            );
        }
    }
}

/// Leaderboard routes take the pseudo-fleet "global", so they are not fleet scoped.
#[test]
fn scope_flags_match_path_params() {
    for e in registry() {
        let tokens = path_tokens(e);
        if !e.id.starts_with("challenges.") {
            assert_eq!(
                e.fleet_scoped,
                tokens.contains("fleetId"),
                "{}: fleetScoped",
                e.id
            );
        }
        assert_eq!(
            e.station_scoped,
            tokens.contains("stationId"),
            "{}: stationScoped",
            e.id
        );
    }
}

#[test]
fn examples_and_status_codes_are_well_formed() {
    for e in registry() {
        if e.method == "GET" {
            assert!(e.request_example.is_none(), "{}: GET with a body", e.id);
        }
        for code in e.status_codes.keys() {
            assert!(
                code.len() == 3 && code.bytes().all(|b| b.is_ascii_digit()),
                "{}: status code {code:?}",
                e.id
            );
        }
        assert!(!e.permission.is_empty(), "{}: no permission", e.id);
    }
}

/// AGENTS.md: config set takes a flat dotted-key map of strings, delete takes an array of keys.
#[test]
fn config_write_examples_match_what_the_api_accepts() {
    for e in registry() {
        let Some(example) = &e.request_example else {
            continue;
        };
        if e.id.ends_with("config.set") {
            assert_eq!(e.method, "POST", "{}", e.id);
            let map = example
                .as_object()
                .expect("config.set example is an object");
            assert!(
                map.values().all(Value::is_string),
                "{}: all values must be strings",
                e.id
            );
        } else if e.id.ends_with("config.delete") {
            assert_eq!(e.method, "DELETE", "{}", e.id);
            let keys = example
                .as_array()
                .expect("config.delete example is an array");
            assert!(keys.iter().all(Value::is_string), "{}", e.id);
        }
    }
}

/// Every route builds against the fixed host with stand-in values, and stays on that host.
#[test]
fn every_endpoint_builds_on_the_api_host() {
    for e in registry() {
        let args: BTreeMap<String, String> = e
            .params
            .iter()
            .map(|p| (p.name.clone(), "x-1".to_string()))
            .collect();
        let url = build_url(DEFAULT_BASE_URL, e, &args).unwrap_or_else(|err| panic!("{err}"));
        assert_eq!(url.host_str(), Some("api.oriondrift.net"), "{}", e.id);
        assert!(!url.path().contains(':'), "{}: {url}", e.id);
        let queries = e
            .params
            .iter()
            .filter(|p| p.location == ParamIn::Query)
            .count();
        assert_eq!(url.query_pairs().count(), queries, "{}: {url}", e.id);
    }
}

#[test]
fn required_query_params_are_enforced_and_values_cannot_add_params() {
    let e = find("fleetEvents.signup.remove").unwrap();
    let mut args: BTreeMap<String, String> = path_tokens(e)
        .into_iter()
        .map(|t| (t.to_string(), "id".to_string()))
        .collect();
    assert!(build_url(DEFAULT_BASE_URL, e, &args).is_err());

    args.insert("signup_id".into(), "a&admin=true#x".into());
    let url = build_url(DEFAULT_BASE_URL, e, &args).unwrap();
    let pairs: Vec<(String, String)> = url.query_pairs().into_owned().collect();
    assert_eq!(
        pairs,
        [("signup_id".to_string(), "a&admin=true#x".to_string())]
    );
    assert_eq!(url.fragment(), None);
}

#[test]
fn unknown_fields_in_an_endpoint_are_refused() {
    let base = serde_json::json!({
        "id": "t.x", "name": "n", "description": "d", "category": "t", "method": "GET",
        "path": "/v1/x", "requiresAuth": true, "permission": "p", "status": "verified"
    });
    assert!(serde_json::from_value::<Endpoint>(base.clone()).is_ok());
    let mut typo = base;
    typo["requiresauth"] = true.into();
    assert!(serde_json::from_value::<Endpoint>(typo).is_err());
}
