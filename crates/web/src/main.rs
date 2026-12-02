use a2view_core::{DEFAULT_BASE_URL, find, registry};
use a2view_transport::{http, logos::Logos, refused, text_params};
use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    env,
    net::Ipv4Addr,
    path::PathBuf,
    sync::{Arc, LazyLock},
};
use tower_http::compression::CompressionLayer;

const PACKS: &[&str] = &[
    "classic",
    "explorer",
    "modbench",
    "roster",
    "stationcontrol",
    "pocket",
    "bulktools",
    "fleetsetup",
    "wallboard",
];
static WEB_REGISTRY: LazyLock<String> =
    LazyLock::new(|| serde_json::to_string(registry()).expect("serializable endpoint registry"));
const CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

struct App {
    client: reqwest::Client,
    logos: Logos,
    key: Option<String>,
    login: Option<String>,
    origin: String,
    authority: String,
    ui: PathBuf,
    additional_options: bool,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port = env::var("A2VIEW_PORT")
        .unwrap_or_else(|_| "8766".into())
        .parse()?;
    let login = env::var("A2VIEW_TAILSCALE_LOGIN")
        .ok()
        .filter(|s| !s.trim().is_empty());
    let local_origin = format!("http://127.0.0.1:{port}");
    let origin = env::var("A2VIEW_ORIGIN").unwrap_or_else(|_| local_origin.clone());
    let expected: Uri = origin.parse()?;
    let authority = expected.authority().ok_or("A2VIEW_ORIGIN needs a host")?;
    if expected
        .path_and_query()
        .is_some_and(|part| part.as_str() != "/")
        || origin.ends_with('/')
        || (login.is_some()
            && (expected.scheme_str() != Some("https")
                || !expected.host().is_some_and(|h| h.ends_with(".ts.net"))))
        || (login.is_none() && origin != local_origin)
    {
        return Err("Set an exact HTTPS .ts.net origin and Tailscale login for Serve, or use the default loopback origin.".into());
    }
    let key = match env::var("A2VIEW_KEY_FILE") {
        Ok(path) => Some(tokio::fs::read_to_string(path).await?.trim().to_owned()),
        Err(env::VarError::NotPresent) => None,
        Err(error) => return Err(error.into()),
    };
    if key
        .as_ref()
        .is_some_and(|key| key.is_empty() || HeaderValue::from_str(key).is_err())
    {
        return Err("The Orion Drift key file is empty or invalid.".into());
    }
    if login.is_some() && key.is_none() {
        return Err("A2VIEW_KEY_FILE is required in Tailscale mode.".into());
    }
    let app = Arc::new(App {
        client: http::client(),
        logos: Logos::new(),
        key,
        login,
        authority: authority.to_string(),
        origin,
        ui: env::var_os("A2VIEW_UI_DIR").map_or_else(|| PathBuf::from("ui"), PathBuf::from),
        additional_options: env::var("A2VIEW_ADDITIONAL_OPTIONS").as_deref() == Ok("true"),
    });
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    println!("A-Two-View listening on {}", listener.local_addr()?);
    axum::serve(listener, routes(app)).await?;
    Ok(())
}

fn routes(app: Arc<App>) -> Router {
    let static_routes = Router::new()
        .route(
            "/tools",
            get(|| async { html(include_str!("../static/index.html")) }),
        )
        .route(
            "/app.js",
            get(|headers: HeaderMap| async move {
                static_asset(
                    &headers,
                    "text/javascript",
                    include_bytes!("../static/app.js").as_slice(),
                )
            }),
        )
        .route(
            "/app.css",
            get(|headers: HeaderMap| async move {
                static_asset(
                    &headers,
                    "text/css",
                    include_bytes!("../static/app.css").as_slice(),
                )
            }),
        )
        .route(
            "/bridge.js",
            get(|headers: HeaderMap| async move {
                static_asset(
                    &headers,
                    "text/javascript",
                    include_bytes!("../static/bridge.js").as_slice(),
                )
            }),
        )
        .route(
            "/registry.json",
            get(|headers: HeaderMap| async move {
                static_asset(&headers, "application/json", WEB_REGISTRY.as_bytes())
            }),
        )
        .route("/{pack}/{*file}", get(pack_file))
        .layer(CompressionLayer::new());

    Router::new()
        .merge(static_routes)
        .route(
            "/",
            get(|| async { Redirect::temporary("/classic/index.html") }),
        )
        .route("/api/invoke", post(invoke))
        .route("/healthz", get(|| async { "ok" }))
        .layer(DefaultBodyLimit::max(1024 * 1024))
        .layer(middleware::from_fn_with_state(app.clone(), authorize))
        .with_state(app)
}

fn field<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut values = headers.get_all(name).iter();
    let value = values.next()?.to_str().ok()?;
    values.next().is_none().then_some(value)
}

async fn authorize(State(app): State<Arc<App>>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    if field(headers, "host") != Some(&app.authority)
        || app
            .login
            .as_deref()
            .is_some_and(|login| field(headers, "tailscale-user-login") != Some(login))
    {
        return (
            StatusCode::FORBIDDEN,
            "Open A-Two-View from its configured address and account.",
        )
            .into_response();
    }
    if req.method() == "POST"
        && (field(headers, "origin") != Some(&app.origin)
            || field(headers, "x-a2view-request") != Some("1"))
    {
        return (StatusCode::FORBIDDEN, "Request origin rejected.").into_response();
    }
    let mut response = next.run(req).await;
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers
        .entry(header::CACHE_CONTROL)
        .or_insert(HeaderValue::from_static("no-store"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
}

fn html(content: impl Into<Body>) -> Response {
    asset("text/html; charset=utf-8", content)
}

fn asset(kind: &'static str, content: impl Into<Body>) -> Response {
    ([(header::CONTENT_TYPE, kind)], content.into()).into_response()
}

fn static_asset(
    headers: &HeaderMap,
    kind: &'static str,
    bytes: impl AsRef<[u8]> + Into<Body>,
) -> Response {
    let digest = format!("\"{:x}\"", Sha256::digest(bytes.as_ref()));
    let tag = format!("W/{digest}");
    let unchanged = headers
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .map(str::trim)
        .any(|value| value == "*" || value.strip_prefix("W/").unwrap_or(value) == digest);
    let mut response = if unchanged {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        asset(kind, bytes)
    };
    response.headers_mut().insert(
        header::ETAG,
        HeaderValue::from_str(&tag).expect("hex digest is a valid header value"),
    );
    response
        .headers_mut()
        .insert(header::VARY, HeaderValue::from_static("accept-encoding"));
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-cache"),
    );
    response
}

async fn pack_file(
    State(app): State<Arc<App>>,
    Path((pack, file)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    if !PACKS.contains(&pack.as_str())
        || !file.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    let path = app.ui.join(pack).join(&file);
    if file == "index.html" {
        return match tokio::fs::read_to_string(path).await {
            Ok(page) => html(page.replacen(
                "<head>",
                "<head><script defer src=\"/bridge.js\"></script>",
                1,
            )),
            Err(_) => StatusCode::NOT_FOUND.into_response(),
        };
    }
    let kind = match path.extension().and_then(|extension| extension.to_str()) {
        Some("js") => "text/javascript",
        Some("css") => "text/css",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    match tokio::fs::read(path).await {
        Ok(bytes) => static_asset(&headers, kind, bytes),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(Deserialize)]
struct Invocation {
    command: String,
    #[serde(default)]
    args: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EndpointCall {
    endpoint_id: String,
    credential_id: Option<String>,
    params: Option<BTreeMap<String, Value>>,
    body: Option<Value>,
}

async fn invoke(State(app): State<Arc<App>>, Json(call): Json<Invocation>) -> Response {
    match dispatch(&app, call).await {
        Ok(data) => Json(data).into_response(),
        Err(message) => {
            (StatusCode::BAD_REQUEST, Json(json!({ "error": message }))).into_response()
        }
    }
}

async fn dispatch(app: &App, call: Invocation) -> Result<Value, String> {
    match call.command.as_str() {
        "registry_list" => Ok(json!(registry())),
        "web_settings" => Ok(json!({ "additionalOptions": app.additional_options })),
        "credentials_list" => Ok(if app.key.is_some() {
            json!([{ "id": "server", "label": "Homelab" }])
        } else {
            json!([])
        }),
        "fleet_logo" => Ok(json!(
            app.logos
                .get(call.args["fleetId"].as_str().ok_or("Missing fleet ID")?)
                .await
        )),
        "endpoint_call" => {
            let call: EndpointCall =
                serde_json::from_value(call.args).map_err(|_| "Invalid endpoint call")?;
            let endpoint = find(&call.endpoint_id).ok_or("Unknown endpoint")?;
            refused(&call.endpoint_id, call.body.as_ref(), || {
                app.additional_options
            })?;
            let args = text_params(call.params.unwrap_or_default())
                .map_err(|_| "Invalid endpoint parameters")?;
            if call
                .credential_id
                .as_deref()
                .is_some_and(|id| id != "server")
            {
                return Err("Unknown credential".into());
            }
            let key = if endpoint.requires_auth {
                Some(
                    app.key
                        .as_deref()
                        .ok_or("No Orion Drift key has been configured on the server.")?,
                )
            } else {
                None
            };
            let result = http::call(
                &app.client,
                DEFAULT_BASE_URL,
                endpoint,
                key,
                &args,
                call.body.as_ref(),
            )
            .await?;
            if result.ok && matches!(call.endpoint_id.as_str(), "fleet.list" | "fleet.get") {
                app.logos.learn(&result.data);
            }
            Ok(json!(result))
        }
        _ => Err("Unknown command".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn serve_restricts_access_and_rejects_cross_origin_commands() {
        let origin = "https://lab.example.ts.net:8444";
        let authority = "lab.example.ts.net:8444";
        let login = "operator@example.test";
        let app = Arc::new(App {
            client: http::client(),
            logos: Logos::new(),
            key: Some("fake.secret.for-test".into()),
            login: Some(login.into()),
            origin: origin.into(),
            authority: authority.into(),
            ui: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../ui"),
            additional_options: false,
        });
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, routes(app)).await.unwrap() });
        let client = http::client();

        let home = |host| client.get(format!("{base}/")).header(header::HOST, host);
        assert_eq!(
            home(authority).send().await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            home("wrong.example")
                .header("tailscale-user-login", login)
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            home(authority)
                .header("tailscale-user-login", "other@example.test")
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        let landing = home(authority)
            .header("tailscale-user-login", login)
            .send()
            .await
            .unwrap();
        assert_eq!(landing.status(), StatusCode::TEMPORARY_REDIRECT);
        assert_eq!(landing.headers()[header::LOCATION], "/classic/index.html");

        let command = |body: Value| {
            client
                .post(format!("{base}/api/invoke"))
                .header(header::HOST, authority)
                .header("tailscale-user-login", login)
                .header("x-a2view-request", "1")
                .json(&body)
        };

        assert_eq!(
            command(json!({"command":"credentials_list"}))
                .header(header::ORIGIN, "https://elsewhere.test")
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        let response = command(json!({"command":"credentials_list"}))
            .header(header::ORIGIN, origin)
            .header(header::ACCEPT_ENCODING, "gzip")
            .send()
            .await
            .unwrap();
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        assert!(!response.headers().contains_key(header::CONTENT_ENCODING));
        assert_eq!(
            response.json::<Value>().await.unwrap(),
            json!([{"id":"server", "label":"Homelab"}])
        );

        for endpoint in ["fleet.delete", "apiKeys.list", "unknown"] {
            let response =
                command(json!({"command":"endpoint_call","args":{"endpointId":endpoint}}))
                    .header(header::ORIGIN, origin)
                    .send()
                    .await
                    .unwrap();
            assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        }

        let pack = client
            .get(format!("{base}/bulktools/index.html"))
            .header(header::HOST, authority)
            .header("tailscale-user-login", login)
            .send()
            .await
            .unwrap();
        assert_eq!(pack.status(), StatusCode::OK);
        assert_eq!(pack.headers()[header::CACHE_CONTROL], "no-store");
        assert!(
            pack.text()
                .await
                .unwrap()
                .contains("<head><script defer src=\"/bridge.js\"></script>")
        );
        let script = client
            .get(format!("{base}/bridge.js"))
            .header(header::HOST, authority)
            .header("tailscale-user-login", login)
            .header(header::ACCEPT_ENCODING, "gzip")
            .send()
            .await
            .unwrap();
        assert_eq!(script.headers()[header::CONTENT_ENCODING], "gzip");
        let registry_response = client
            .get(format!("{base}/registry.json"))
            .header(header::HOST, authority)
            .header("tailscale-user-login", login)
            .send()
            .await
            .unwrap();
        assert_eq!(
            registry_response.headers()[header::CACHE_CONTROL],
            "private, no-cache"
        );
        assert_eq!(
            registry_response.json::<Value>().await.unwrap(),
            json!(registry())
        );

        let logo = client
            .get(format!("{base}/classic/orion-drift.webp"))
            .header(header::HOST, authority)
            .header("tailscale-user-login", login)
            .send()
            .await
            .unwrap();
        assert_eq!(logo.status(), StatusCode::OK);
        assert_eq!(logo.headers()[header::CONTENT_TYPE], "image/webp");
        assert_eq!(logo.headers()[header::CACHE_CONTROL], "private, no-cache");
        let tag = logo.headers()[header::ETAG].to_str().unwrap().to_owned();
        let conditional = |tag: &str| {
            client
                .get(format!("{base}/classic/orion-drift.webp"))
                .header(header::HOST, authority)
                .header(header::IF_NONE_MATCH, tag)
        };
        let cached = conditional(&tag)
            .header("tailscale-user-login", login)
            .send()
            .await
            .unwrap();
        assert_eq!(cached.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(cached.headers()[header::ETAG], tag);
        assert!(cached.bytes().await.unwrap().is_empty());
        assert_eq!(
            conditional(&tag).send().await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            conditional(r#""stale""#)
                .header("tailscale-user-login", login)
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::OK
        );
        assert_eq!(
            logo.bytes().await.unwrap().as_ref(),
            include_bytes!("../../../ui/classic/orion-drift.webp")
        );
        server.abort();
    }
}
