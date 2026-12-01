//! Fleet logos. Packs may not load remote images: the content security policy blocks them,
//! because an image address chosen by a pack could carry data out. So the app fetches a
//! fleet's logo itself, and only from the address the API gave for that fleet. A pack passes
//! a fleet id, never an address.

use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const MAX_BYTES: usize = 2 * 1024 * 1024;
/// The most the cached data: URLs may take in all; past it, other fleets' images are dropped.
const MAX_CACHE: usize = 64 * 1024 * 1024;
const KINDS: [&str; 5] = [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/svg+xml",
];

/// Hosts (and their subdomains) a logo may come from. Rust fetches what a fleet's config names,
/// and anyone who can write that config chooses it, so an open list would let them make the app
/// send requests anywhere, LAN hosts included. Entries are domain names, so IP literals never match.
// shortcut: the logo is a free-text URL in the official dashboard (no upload, no fixed host), and
// no real fleet's logo has been seen yet. These are common public image hosts, guessed; the owner
// chose an allowlist over "any public host" (2026-11-14). Add the hosts real fleets use once
// fleet.list has been read with a key.
const LOGO_HOSTS: [&str; 6] = [
    "oriondrift.net",
    "i.imgur.com",
    "cdn.discordapp.com",
    "media.discordapp.net",
    "raw.githubusercontent.com",
    "i.ibb.co",
];

/// Whether the app may fetch a logo from this address, or follow a redirect to it.
fn allowed(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.host_str().is_some_and(|host| {
            LOGO_HOSTS.iter().any(|h| {
                host.strip_suffix(h)
                    .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
            })
        })
}

/// A failed fetch is tried again after this long, so a host that was briefly down recovers.
const RETRY_AFTER: Duration = Duration::from_secs(600);

struct Entry {
    address: String,
    image: Option<String>,
    failed_at: Option<Instant>,
    /// Held while this address is fetched, so callers asking at the same time share one fetch.
    fetching: Arc<tokio::sync::Mutex<()>>,
}

impl Entry {
    fn new(address: String) -> Self {
        Self {
            address,
            image: None,
            failed_at: None,
            fetching: Arc::default(),
        }
    }
}

pub struct Logos {
    /// Fleet id → its logo address as last seen in an API answer, and what fetching it gave.
    entries: Mutex<HashMap<String, Entry>>,
    client: reqwest::Client,
}

impl Default for Logos {
    fn default() -> Self {
        Self::new()
    }
}

impl Logos {
    pub fn new() -> Self {
        let client = crate::http::builder()
            .timeout(Duration::from_secs(10))
            // Image hosts redirect to CDNs; no key is ever sent here, but stay on allowed hosts.
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if allowed(attempt.url()) && attempt.previous().len() < 5 {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()
            .expect("HTTP client settings are valid");
        Self {
            entries: Mutex::default(),
            client,
        }
    }

    /// Notes the logo address of every fleet in an API answer (fleet.list, fleet.get). A fleet
    /// answer whose config is an object without an allowed logo forgets the old one; a null
    /// config (fleet.list without include_config) says nothing about the logo.
    pub fn learn(&self, data: &Value) {
        match data {
            Value::Object(map) => {
                if let (Some(Value::String(id)), Some(_), Some(Value::Object(config))) = (
                    map.get("fleet_id"),
                    map.get("fleet_name"),
                    map.get("config"),
                ) {
                    let logo = config
                        .get("logo")
                        .and_then(Value::as_str)
                        .filter(|l| reqwest::Url::parse(l).is_ok_and(|u| allowed(&u)));
                    let mut entries = self.entries.lock().unwrap();
                    match logo {
                        Some(logo) if entries.get(id).is_some_and(|e| e.address == logo) => {}
                        Some(logo) => {
                            entries.insert(id.clone(), Entry::new(logo.to_string()));
                        }
                        None => {
                            entries.remove(id);
                        }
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
        let (address, _fetching) = loop {
            let fetching = self.entries.lock().unwrap().get(fleet_id)?.fetching.clone();
            // Waits for a fetch already under way, then finds its answer in the cache below.
            let guard = fetching.clone().lock_owned().await;
            let entries = self.entries.lock().unwrap();
            let entry = entries.get(fleet_id)?;
            if !Arc::ptr_eq(&entry.fetching, &fetching) {
                continue; // learn() replaced the entry while we waited; wait on the new one
            }
            if entry.image.is_some() || entry.failed_at.is_some_and(|t| t.elapsed() < RETRY_AFTER) {
                return entry.image.clone();
            }
            break (entry.address.clone(), guard);
        };
        let image = fetch(&self.client, &address).await;
        // Use the answer only if the fleet still has this address: it may have changed meanwhile.
        let mut entries = self.entries.lock().unwrap();
        match entries.get_mut(fleet_id) {
            Some(entry) if entry.address == address => {
                entry.failed_at = image.is_none().then(Instant::now);
                entry.image = image.clone();
            }
            _ => return None,
        }
        trim(&mut entries, fleet_id, MAX_CACHE);
        image
    }
}

/// Drops other fleets' images until all of them fit in `cap` bytes. A dropped one is fetched
/// again when asked for.
// shortcut: drops whichever comes first, not the least recently used; fine while few fleets
// have logos, upgrade if logos are seen being fetched over and over.
fn trim(entries: &mut HashMap<String, Entry>, keep: &str, cap: usize) {
    let mut total: usize = entries
        .values()
        .filter_map(|e| e.image.as_ref())
        .map(String::len)
        .sum();
    for (id, entry) in entries.iter_mut() {
        if total <= cap {
            break;
        }
        if id != keep
            && let Some(image) = entry.image.take()
        {
            total -= image.len();
        }
    }
}

/// Whether the bytes start the way a file of that type does, so a mislabelled file is refused.
fn looks_like(kind: &str, bytes: &[u8]) -> bool {
    match kind {
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
        "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        "image/webp" => bytes.len() > 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP",
        "image/svg+xml" => {
            let head =
                String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).to_ascii_lowercase();
            head.trim_start_matches('\u{feff}')
                .trim_start()
                .starts_with('<')
                && head.contains("<svg")
        }
        _ => false,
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
    if !looks_like(&kind, &bytes) {
        return None;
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
    fn only_fleet_logos_given_over_https_are_learned_and_removed_ones_are_forgotten() {
        let logos = Logos::new();
        logos.learn(&json!({ "items": [
            { "fleet_id": "a", "fleet_name": "A", "config": { "logo": "https://i.imgur.com/a.png" } },
            { "fleet_id": "b", "fleet_name": "B", "config": { "logo": "http://i.imgur.com/b.png" } },
            // A station's config also has a logo, but it is not the fleet's.
            { "fleet_id": "c", "station_id": "s", "config": { "logo": "https://i.imgur.com/c.png" } },
        ]}));
        let address = |id: &str| {
            logos
                .entries
                .lock()
                .unwrap()
                .get(id)
                .map(|e| e.address.clone())
        };
        assert_eq!(address("a").as_deref(), Some("https://i.imgur.com/a.png"));
        assert!(address("b").is_none() && address("c").is_none());
        // fleet.list without include_config answers config: null; that keeps the logo.
        logos.learn(&json!({ "fleet_id": "a", "fleet_name": "A", "config": null }));
        assert_eq!(address("a").as_deref(), Some("https://i.imgur.com/a.png"));
        logos.learn(&json!({ "fleet_id": "a", "fleet_name": "A", "config": {} }));
        assert!(address("a").is_none());
    }

    /// A pack that can write fleet config chooses the logo address, so only listed hosts count.
    #[test]
    fn logos_come_only_from_allowed_hosts() {
        let ok = |s: &str| allowed(&s.parse().unwrap());
        assert!(ok("https://i.imgur.com/a.png"));
        assert!(ok("https://cdn.oriondrift.net/a.png"));
        for refused in [
            "https://127.0.0.1/a.png",
            "https://10.0.0.1/a.png",
            "https://[::1]/a.png",
            "https://localhost/a.png",
            "https://evil.example/?d=secret",
            "https://notoriondrift.net/a.png",
            "https://i.imgur.com.evil.example/a.png",
            "https://i.imgur.com:8443/a.png",
            "http://i.imgur.com/a.png",
        ] {
            assert!(!ok(refused), "{refused}");
        }
        let logos = Logos::new();
        for host in ["127.0.0.1", "10.0.0.1", "evil.example"] {
            let logo = format!("https://{host}/a.png");
            logos
                .learn(&json!({ "fleet_id": host, "fleet_name": "X", "config": { "logo": logo } }));
            assert!(!logos.entries.lock().unwrap().contains_key(host), "{host}");
        }
    }

    #[test]
    fn mislabelled_files_are_refused() {
        assert!(looks_like("image/png", b"\x89PNG\r\n\x1a\nrest"));
        assert!(!looks_like("image/png", b"<html>"));
        assert!(looks_like(
            "image/svg+xml",
            b"\xef\xbb\xbf  <?xml version=\"1.0\"?><svg></svg>"
        ));
        assert!(!looks_like("image/svg+xml", b"just text"));
    }

    #[test]
    fn every_kind_checks_its_magic_bytes() {
        assert!(looks_like("image/jpeg", b"\xff\xd8\xff\xe0"));
        assert!(!looks_like("image/jpeg", b"\xff\xd8"));
        assert!(looks_like("image/gif", b"GIF89a.."));
        assert!(!looks_like("image/gif", b"GIF90a.."));
        assert!(looks_like("image/webp", b"RIFF\0\0\0\0WEBPVP8 "));
        assert!(!looks_like("image/webp", b"RIFF\0\0\0\0WAVEfmt "));
        assert!(!looks_like("image/svg+xml", b"<html><body>"));
        assert!(!looks_like("text/html", b"<svg>"));
    }

    #[tokio::test]
    async fn unknown_fleets_get_no_logo_and_fetched_ones_are_kept() {
        let logos = Logos::new();
        assert_eq!(logos.get("nobody").await, None);

        // learn() only takes https addresses; the test server is http, so set the entry directly.
        let address = serve_once("content-type: image/gif\r\n", b"GIF89a").await;
        logos
            .entries
            .lock()
            .unwrap()
            .insert("f".into(), Entry::new(address));
        let first = logos.get("f").await;
        assert_eq!(first.as_deref(), Some("data:image/gif;base64,R0lGODlh"));
        // The server answered once and is gone: this comes from the cache.
        assert_eq!(logos.get("f").await, first);
    }

    #[tokio::test]
    async fn a_failed_fetch_is_remembered_and_a_new_address_resets_it() {
        let logos = Logos::new();
        let address = serve_once("content-type: text/html\r\n", b"<html>").await;
        logos
            .entries
            .lock()
            .unwrap()
            .insert("f".into(), Entry::new(address));
        assert_eq!(logos.get("f").await, None);
        assert!(logos.entries.lock().unwrap()["f"].failed_at.is_some());

        logos.learn(&json!({ "fleet_id": "f", "fleet_name": "F", "config": { "logo": "https://i.imgur.com/new.png" } }));
        let entries = logos.entries.lock().unwrap();
        assert_eq!(entries["f"].address, "https://i.imgur.com/new.png");
        assert!(entries["f"].failed_at.is_none() && entries["f"].image.is_none());
    }

    /// The test server answers one request only, so both callers get the image only if they
    /// share the fetch.
    #[tokio::test]
    async fn callers_asking_at_once_share_one_fetch() {
        let logos = Logos::new();
        let address = serve_once("content-type: image/gif\r\n", b"GIF89a").await;
        logos
            .entries
            .lock()
            .unwrap()
            .insert("f".into(), Entry::new(address));
        let (a, b) = tokio::join!(logos.get("f"), logos.get("f"));
        assert_eq!(a.as_deref(), Some("data:image/gif;base64,R0lGODlh"));
        assert_eq!(a, b);
    }

    #[test]
    fn the_cache_drops_other_images_past_its_cap() {
        let mut entries = HashMap::new();
        for id in ["a", "b", "c"] {
            let mut entry = Entry::new(String::new());
            entry.image = Some("x".repeat(10));
            entries.insert(id.to_string(), entry);
        }
        trim(&mut entries, "b", 25);
        assert_eq!(entries.values().filter(|e| e.image.is_some()).count(), 2);
        assert!(entries["b"].image.is_some(), "the new image stays");
        trim(&mut entries, "b", 5);
        assert!(entries["b"].image.is_some());
        assert_eq!(entries.values().filter(|e| e.image.is_some()).count(), 1);
    }

    #[tokio::test]
    async fn oversized_images_are_refused() {
        let client = reqwest::Client::new();
        let mut big = b"\x89PNG\r\n\x1a\n".to_vec();
        big.resize(MAX_BYTES + 1, 0);
        let address = serve_once("content-type: image/png\r\n", big.leak()).await;
        assert_eq!(fetch(&client, &address).await, None);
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
        let png = serve_once("content-type: image/png\r\n", b"\x89PNG\r\n\x1a\n").await;
        assert_eq!(
            fetch(&client, &png).await.as_deref(),
            Some("data:image/png;base64,iVBORw0KGgo=")
        );
        let fake = serve_once("content-type: image/png\r\n", b"foo").await;
        assert_eq!(fetch(&client, &fake).await, None);
        let html = serve_once("content-type: text/html\r\n", b"<script>").await;
        assert_eq!(fetch(&client, &html).await, None);
    }
}
