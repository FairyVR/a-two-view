//! Orion Drift (A2) API endpoint registry.
//!
//! Every route lives as data in `endpoints.json`. Nothing else in the app may hardcode an
//! API path: look the endpoint up by id and build the URL with [`build_url`].

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::LazyLock;
use url::Url;

pub const DEFAULT_BASE_URL: &str = "https://api.oriondrift.net";
/// The API reads the key from this header. It is NOT `Authorization: Bearer`.
pub const AUTH_HEADER: &str = "x-api-key";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Verified,
    Unverified,
    Deprecated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ParamIn {
    Path,
    Query,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Param {
    pub name: String,
    #[serde(rename = "in")]
    pub location: ParamIn,
    pub required: bool,
    pub description: Option<String>,
    pub example: Option<Value>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Endpoint {
    /// Stable id, dot-namespaced by module, e.g. `fleet.list`.
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub method: String,
    /// Path relative to the base URL, with `:token` path params.
    pub path: String,
    #[serde(default)]
    pub params: Vec<Param>,
    pub requires_auth: bool,
    /// Real per-fleet scope name, e.g. `station_config:write`. Advisory: the server decides.
    pub permission: String,
    #[serde(default)]
    pub fleet_scoped: bool,
    #[serde(default)]
    pub station_scoped: bool,
    pub request_example: Option<Value>,
    pub response_example: Option<Value>,
    #[serde(default)]
    pub status_codes: BTreeMap<String, String>,
    pub status: Status,
    pub notes: Option<String>,
}

static REGISTRY: LazyLock<Vec<Endpoint>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../endpoints.json")).expect("endpoints.json is invalid")
});

pub fn registry() -> &'static [Endpoint] {
    &REGISTRY
}

pub fn find(id: &str) -> Option<&'static Endpoint> {
    registry().iter().find(|e| e.id == id)
}

/// Build the full URL for an endpoint. `args` holds path and query values by param name.
/// Values are percent-encoded, so an id containing `/` or `..` cannot change the route.
pub fn build_url(
    base: &str,
    endpoint: &Endpoint,
    args: &BTreeMap<String, String>,
) -> Result<Url, String> {
    let mut url = Url::parse(base).map_err(|e| format!("bad base URL {base:?}: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("base URL must be http(s), got {base:?}"));
    }

    for param in &endpoint.params {
        if param.required && !args.contains_key(&param.name) {
            return Err(format!(
                "{}: missing required param {:?}",
                endpoint.id, param.name
            ));
        }
    }

    {
        let mut segments = url
            .path_segments_mut()
            .expect("http(s) URLs have path segments");
        segments.pop_if_empty();
        for segment in endpoint.path.split('/').filter(|s| !s.is_empty()) {
            match segment.strip_prefix(':') {
                Some(name) => match args.get(name) {
                    // "." and ".." survive encoding and would be resolved as path traversal.
                    Some(v) if !v.is_empty() && v != "." && v != ".." => segments.push(v),
                    _ => {
                        return Err(format!(
                            "{}: bad or missing path param {name:?}",
                            endpoint.id
                        ));
                    }
                },
                None => segments.push(segment),
            };
        }
    }

    for param in &endpoint.params {
        if param.location == ParamIn::Query
            && let Some(value) = args.get(&param.name)
        {
            url.query_pairs_mut().append_pair(&param.name, value);
        }
    }
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn args(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn registry_is_consistent() {
        let mut ids = BTreeSet::new();
        for e in registry() {
            assert!(ids.insert(&e.id), "duplicate id {}", e.id);
            assert!(e.path.starts_with("/v"), "{}: path {}", e.id, e.path);
            assert!(
                ["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&e.method.as_str()),
                "{}: method {}",
                e.id,
                e.method
            );
            let tokens: BTreeSet<&str> = e
                .path
                .split('/')
                .filter_map(|s| s.strip_prefix(':'))
                .collect();
            let declared: BTreeSet<&str> = e
                .params
                .iter()
                .filter(|p| p.location == ParamIn::Path)
                .map(|p| {
                    assert!(
                        p.required,
                        "{}: path param {} must be required",
                        e.id, p.name
                    );
                    p.name.as_str()
                })
                .collect();
            assert_eq!(
                tokens, declared,
                "{}: path tokens vs declared path params",
                e.id
            );
        }
        assert!(find("fleet.list").is_some());
    }

    #[test]
    fn builds_path_and_query() {
        let e = find("fleet.stations").unwrap();
        let url = build_url(
            DEFAULT_BASE_URL,
            e,
            &args(&[("fleetId", "abc-123"), ("page", "2"), ("undeclared", "x")]),
        )
        .unwrap();
        assert_eq!(
            url.as_str(),
            "https://api.oriondrift.net/v2/fleets/abc-123/stations?page=2"
        );
    }

    #[test]
    fn base_url_with_trailing_slash_or_prefix() {
        let e = find("fleet.list").unwrap();
        let url = build_url("http://localhost:8080/mock/", e, &args(&[])).unwrap();
        assert_eq!(url.as_str(), "http://localhost:8080/mock/v2/fleets");
    }

    #[test]
    fn path_values_cannot_change_the_route() {
        let e = find("station.get").unwrap();
        let url = build_url(DEFAULT_BASE_URL, e, &args(&[("stationId", "a/../b?x=1#f")])).unwrap();
        assert_eq!(url.path(), "/v2/stations/a%2F..%2Fb%3Fx=1%23f");
        assert_eq!(url.query(), None);
        for bad in ["..", ".", ""] {
            assert!(build_url(DEFAULT_BASE_URL, e, &args(&[("stationId", bad)])).is_err());
        }
    }

    #[test]
    fn rejects_missing_param_and_bad_base() {
        let e = find("station.get").unwrap();
        assert!(build_url(DEFAULT_BASE_URL, e, &args(&[])).is_err());
        assert!(build_url("file:///etc", e, &args(&[("stationId", "x")])).is_err());
        assert!(build_url("not a url", e, &args(&[("stationId", "x")])).is_err());
    }
}
