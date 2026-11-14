//! Sends one registry endpoint to the API. The key is added here and never returned.

use a2view_core::{AUTH_HEADER, Endpoint, build_url};
use reqwest::header::HeaderValue;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallResult {
    /// True for a 2xx status.
    pub ok: bool,
    pub status: u16,
    /// The parsed JSON body, or the raw text when the body is not JSON.
    pub data: Value,
    pub duration_ms: u64,
}

/// The biggest API answer read into memory; anything larger is refused, not truncated.
const MAX_BODY: usize = 16 * 1024 * 1024;

/// What every client the app builds shares. Callers set their own timeout and redirect policy.
pub fn builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder().user_agent(concat!("a2view/", env!("CARGO_PKG_VERSION")))
}

pub fn client() -> reqwest::Client {
    builder()
        .timeout(Duration::from_secs(30))
        // A redirect would resend `x-api-key` to wherever the server points.
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("HTTP client settings are valid")
}

pub async fn call(
    client: &reqwest::Client,
    base: &str,
    endpoint: &Endpoint,
    key: Option<&str>,
    args: &BTreeMap<String, String>,
    body: Option<&Value>,
) -> Result<CallResult, String> {
    let url = build_url(base, endpoint, args)?;
    let method = reqwest::Method::from_bytes(endpoint.method.as_bytes())
        .map_err(|_| format!("{}: bad method {:?}", endpoint.id, endpoint.method))?;

    let mut request = client.request(method, url);
    if let Some(key) = key {
        let mut value =
            HeaderValue::from_str(key).map_err(|_| "The API key has invalid characters.")?;
        value.set_sensitive(true); // keeps it out of debug output
        request = request.header(AUTH_HEADER, value);
    }
    if let Some(body) = body {
        request = request.json(body);
    }

    let started = Instant::now();
    let mut response = request.send().await.map_err(|e| unreachable_api(&e))?;
    let status = response.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Could not read the response: {e}"))?
    {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BODY {
            return Err(format!(
                "The response is larger than {} MiB.",
                MAX_BODY >> 20
            ));
        }
    }
    let data = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into_owned()));
    Ok(CallResult {
        ok: status.is_success(),
        status: status.as_u16(),
        data,
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// reqwest's own message stops at "error sending request"; the reason (DNS, TLS
/// certificate, refused connection) is at the bottom of the source chain.
fn unreachable_api(error: &reqwest::Error) -> String {
    let mut cause: &dyn std::error::Error = error;
    while let Some(next) = cause.source() {
        cause = next;
    }
    format!("Could not reach the API: {cause}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    /// One-shot HTTP server: answers the first request with `response` and hands back
    /// what the client sent.
    async fn serve_once(response: &'static str) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let handle = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 1024];
            let head_end = loop {
                if let Some(i) = request.windows(4).position(|w| w == b"\r\n\r\n") {
                    break i + 4;
                }
                let n = socket.read(&mut buf).await.unwrap();
                request.extend_from_slice(&buf[..n]);
            };
            // Read the body too, when the client says it sent one.
            let head = String::from_utf8_lossy(&request[..head_end]).to_lowercase();
            let length: usize = head
                .lines()
                .find_map(|l| l.strip_prefix("content-length:"))
                .map_or(0, |n| n.trim().parse().unwrap());
            while request.len() < head_end + length {
                let n = socket.read(&mut buf).await.unwrap();
                request.extend_from_slice(&buf[..n]);
            }
            socket.write_all(response.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&request).to_lowercase()
        });
        (base, handle)
    }

    fn args(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[tokio::test]
    async fn sends_the_key_header_and_parses_json() {
        let (base, server) = serve_once(
            "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 12\r\n\
             connection: close\r\n\r\n{\"items\":[]}",
        )
        .await;
        let endpoint = a2view_core::find("fleet.stations").unwrap();
        let result = call(
            &client(),
            &base,
            endpoint,
            Some("aaa.bbb.ccc"),
            &args(&[("fleetId", "f1"), ("page", "2")]),
            None,
        )
        .await
        .unwrap();

        assert!(result.ok);
        assert_eq!(result.status, 200);
        assert_eq!(result.data, serde_json::json!({ "items": [] }));
        let request = server.await.unwrap();
        assert!(
            request.starts_with("get /v2/fleets/f1/stations?page=2 http/1.1"),
            "{request}"
        );
        assert!(request.contains("x-api-key: aaa.bbb.ccc"), "{request}");
    }

    #[tokio::test]
    async fn error_status_with_a_non_json_body_is_returned_not_thrown() {
        let (base, server) = serve_once(
            "HTTP/1.1 401 Unauthorized\r\ncontent-length: 4\r\nconnection: close\r\n\r\nnope",
        )
        .await;
        let endpoint = a2view_core::find("fleet.list").unwrap();
        let result = call(&client(), &base, endpoint, None, &args(&[]), None)
            .await
            .unwrap();

        assert!(!result.ok);
        assert_eq!(result.status, 401);
        assert_eq!(result.data, Value::String("nope".into()));
        assert!(!server.await.unwrap().contains("x-api-key"));
    }

    #[tokio::test]
    async fn an_unreachable_server_is_an_error_that_says_why() {
        let endpoint = a2view_core::find("fleet.list").unwrap();
        let error = call(
            &client(),
            "http://127.0.0.1:1",
            endpoint,
            None,
            &args(&[]),
            None,
        )
        .await
        .unwrap_err();
        assert!(error.starts_with("Could not reach the API: "), "{error}");
        assert!(!error.contains("error sending request"), "{error}");
    }

    #[tokio::test]
    async fn writes_send_the_body_as_json() {
        let (base, server) =
            serve_once("HTTP/1.1 204 No Content\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
                .await;
        let endpoint = a2view_core::find("station.config.set").unwrap();
        let body = serde_json::json!({ "config.a.b": "true" });
        let result = call(
            &client(),
            &base,
            endpoint,
            Some("aaa.bbb.ccc"),
            &args(&[("stationId", "s1")]),
            Some(&body),
        )
        .await
        .unwrap();
        assert!(result.ok);
        // An empty body comes back as an empty string, not an error.
        assert_eq!(result.data, Value::String(String::new()));
        let request = server.await.unwrap();
        assert!(
            request.starts_with("post /v2/stations/s1/config "),
            "{request}"
        );
        assert!(
            request.contains("content-type: application/json"),
            "{request}"
        );
        assert!(request.ends_with(r#"{"config.a.b":"true"}"#), "{request}");
    }

    /// canRead in the packs hides a section only on this exact answer, so it must arrive parsed.
    #[tokio::test]
    async fn a_permission_error_comes_back_as_parsed_json() {
        let (base, _server) = serve_once(
            "HTTP/1.1 401 Unauthorized\r\ncontent-length: 36\r\nconnection: close\r\n\r\n\
             {\"error_name\":\"Invalid Permissions\"}",
        )
        .await;
        let endpoint = a2view_core::find("fleet.list").unwrap();
        let result = call(&client(), &base, endpoint, None, &args(&[]), None)
            .await
            .unwrap();
        assert_eq!((result.ok, result.status), (false, 401));
        assert_eq!(result.data["error_name"], "Invalid Permissions");
    }

    /// Fails before anything is sent (the base is unreachable anyway), and does not echo the key.
    #[tokio::test]
    async fn bad_keys_and_missing_params_fail_before_sending() {
        let endpoint = a2view_core::find("station.get").unwrap();
        let error = call(
            &client(),
            "http://127.0.0.1:1",
            endpoint,
            Some("aaa\nsecret"),
            &args(&[("stationId", "s1")]),
            None,
        )
        .await
        .unwrap_err();
        assert!(
            !error.contains("secret") && error.contains("invalid characters"),
            "{error}"
        );
        let error = call(
            &client(),
            "http://127.0.0.1:1",
            endpoint,
            None,
            &args(&[]),
            None,
        )
        .await
        .unwrap_err();
        assert!(error.contains("stationId"), "{error}");
    }

    #[tokio::test]
    async fn oversized_answers_are_refused() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0; 1024];
            let _ = socket.read(&mut request).await;
            let head = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n",
                MAX_BODY + 1
            );
            // The client hangs up part way, so write errors are expected.
            let _ = socket.write_all(head.as_bytes()).await;
            let _ = socket.write_all(&vec![b'x'; MAX_BODY + 1]).await;
        });
        let endpoint = a2view_core::find("fleet.list").unwrap();
        let error = call(&client(), &base, endpoint, None, &args(&[]), None)
            .await
            .unwrap_err();
        assert!(error.contains("larger than"), "{error}");
    }

    #[tokio::test]
    async fn redirects_are_not_followed() {
        let (base, _server) = serve_once(
            "HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:1/steal\r\ncontent-length: 0\r\n\
             connection: close\r\n\r\n",
        )
        .await;
        let endpoint = a2view_core::find("fleet.list").unwrap();
        let result = call(
            &client(),
            &base,
            endpoint,
            Some("aaa.bbb.ccc"),
            &args(&[]),
            None,
        )
        .await
        .unwrap();
        assert_eq!(result.status, 302);
    }
}
