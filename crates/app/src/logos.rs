//! Fleet logos. Packs may not load remote images: the content security policy blocks them,
//! because an image address chosen by a pack could carry data out. So the app fetches a
//! fleet's logo itself, and only from the address the API gave for that fleet. A pack passes
//! a fleet id, never an address.

use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

const MAX_BYTES: usize = 2 * 1024 * 1024;
const KINDS: [&str; 5] = [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/svg+xml",
];

pub struct Logos {
    /// Fleet id → logo address, as seen in API answers.
    addresses: Mutex<HashMap<String, String>>,
    /// Fleet id → the logo as a data: URL, or None when it could not be fetched.
    images: Mutex<HashMap<String, Option<String>>>,
    client: reqwest::Client,
}

impl Logos {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            // Image hosts redirect to CDNs; no key is ever sent here, but stay on https.
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.url().scheme() == "https" && attempt.previous().len() < 5 {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .user_agent(concat!("a2view/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("HTTP client settings are valid");
        Self {
            addresses: Mutex::default(),
            images: Mutex::default(),
            client,
        }
    }

    /// Remembers the logo address of every fleet in an API answer (fleet.list, fleet.get).
    pub fn learn(&self, data: &Value) {
        match data {
            Value::Object(map) => {
                if let (Some(Value::String(id)), Some(_), Some(Value::String(logo))) = (
                    map.get("fleet_id"),
                    map.get("fleet_name"),
                    map.get("config").and_then(|c| c.get("logo")),
                ) && logo.starts_with("https://")
                {
                    let mut addresses = self.addresses.lock().unwrap();
                    if addresses.get(id) != Some(logo) {
                        addresses.insert(id.clone(), logo.clone());
                        self.images.lock().unwrap().remove(id);
                    }
                }
                map.values().for_each(|v| self.learn(v));
            }
            Value::Array(items) => items.iter().for_each(|v| self.learn(v)),
            _ => {}
        }
    }

    /// The fleet's logo as a data: URL, or None if the API named none or it could not be fetched.
    pub async fn get(&self, fleet_id: &str) -> Option<String> {
        if let Some(image) = self.images.lock().unwrap().get(fleet_id) {
            return image.clone();
        }
        let address = self.addresses.lock().unwrap().get(fleet_id).cloned()?;
        let image = fetch(&self.client, &address).await;
        self.images
            .lock()
            .unwrap()
            .insert(fleet_id.to_string(), image.clone());
        image
    }
}

async fn fetch(client: &reqwest::Client, address: &str) -> Option<String> {
    let mut response = client.get(address).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let kind = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)?
        .to_str()
        .ok()?
        .split(';')
        .next()?
        .trim()
        .to_ascii_lowercase();
    if !KINDS.contains(&kind.as_str()) {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BYTES {
            return None;
        }
    }
    Some(format!("data:{kind};base64,{}", base64(&bytes)))
}

fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, b)| n | u32::from(*b) << (16 - 8 * i));
        for i in 0..4 {
            out.push(if i <= chunk.len() {
                TABLE[(n >> (18 - 6 * i) & 63) as usize] as char
            } else {
                '='
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn base64_matches_the_standard() {
        let cases = [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
        ];
        for (plain, encoded) in cases {
            assert_eq!(base64(plain.as_bytes()), encoded);
        }
    }

    #[test]
    fn only_fleet_logos_given_over_https_are_learned() {
        let logos = Logos::new();
        logos.learn(&json!({ "items": [
            { "fleet_id": "a", "fleet_name": "A", "config": { "logo": "https://img.example/a.png" } },
            { "fleet_id": "b", "fleet_name": "B", "config": { "logo": "http://img.example/b.png" } },
            // A station's config also has a logo, but it is not the fleet's.
            { "fleet_id": "c", "station_id": "s", "config": { "logo": "https://img.example/c.png" } },
        ]}));
        let addresses = logos.addresses.lock().unwrap();
        assert_eq!(
            addresses.get("a").map(String::as_str),
            Some("https://img.example/a.png")
        );
        assert!(!addresses.contains_key("b") && !addresses.contains_key("c"));
    }

    async fn serve_once(head: &'static str, body: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}/logo", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0; 1024];
            let _ = socket.read(&mut request).await;
            let reply = format!(
                "HTTP/1.1 200 OK\r\n{head}content-length: {}\r\n\r\n",
                body.len()
            );
            socket.write_all(reply.as_bytes()).await.unwrap();
            socket.write_all(body).await.unwrap();
        });
        address
    }

    #[tokio::test]
    async fn images_become_data_urls_and_other_files_are_refused() {
        let client = reqwest::Client::new();
        let png = serve_once("content-type: image/png\r\n", b"foo").await;
        assert_eq!(
            fetch(&client, &png).await.as_deref(),
            Some("data:image/png;base64,Zm9v")
        );
        let html = serve_once("content-type: text/html\r\n", b"<script>").await;
        assert_eq!(fetch(&client, &html).await, None);
    }
}
