//! What the shell keeps on disk: settings and the key index as JSON files, and the API
//! keys themselves in the OS keyring (Secret Service / Keychain / Credential Manager).

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::io::ErrorKind;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const KEYRING_SERVICE: &str = "a2view";

/// Adding or removing a key reads the index, changes the keyring, then rewrites the index.
/// Two of those overlapping would drop an entry, so they run one at a time.
static INDEX_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub ui_pack: String,
    /// Shows actions that are easy to regret (delete fleet, move or delete station, restart).
    /// Off unless the user turns it on in the app's own settings window.
    #[serde(default)]
    pub additional_options: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            ui_pack: "classic".into(),
            additional_options: false,
        }
    }
}

/// A stored key as the UI sees it: an opaque id and a label, never the key itself.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Credential {
    pub id: String,
    pub label: String,
}

/// A missing file reads as the default value. A corrupt one is an error.
pub fn read<T: DeserializeOwned + Default>(path: &Path) -> Result<T, String> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| format!("{}: {e}", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(T::default()),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

pub fn write<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let err = |e: std::io::Error| format!("{}: {e}", path.display());
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    // Write beside the file, then rename, so a crash mid-write cannot truncate it.
    let tmp = path.with_extension("tmp");
    let json = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, json).map_err(err)?;
    std::fs::rename(&tmp, path).map_err(err)
}

/// Orion Drift keys are JWTs: three non-empty base64url segments joined by dots.
pub fn validate_key(key: &str) -> Result<&str, String> {
    let key = key.trim();
    let segments: Vec<&str> = key.split('.').collect();
    let base64url = |s: &&str| {
        !s.is_empty()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    };
    if segments.len() == 3 && segments.iter().all(base64url) {
        Ok(key)
    } else {
        Err("That doesn't look like an API key. Keys have three parts separated by dots.".into())
    }
}

fn keyring_entry(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, id).map_err(|e| format!("system keyring: {e}"))
}

pub fn add_credential(index: &Path, label: &str, key: &str) -> Result<Credential, String> {
    let label = label.trim();
    if label.is_empty() || label.chars().count() > 64 {
        return Err("Give the key a name of 1 to 64 characters.".into());
    }
    let key = validate_key(key)?;
    let _one_at_a_time = INDEX_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut credentials: Vec<Credential> = read(index)?;

    // The id only has to be unique on this machine, so the clock is enough.
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let credential = Credential {
        id: format!("{nanos:x}"),
        label: label.into(),
    };

    let entry = keyring_entry(&credential.id)?;
    entry
        .set_password(key)
        .map_err(|e| format!("system keyring: {e}"))?;
    credentials.push(credential.clone());
    if let Err(e) = write(index, &credentials) {
        // Nothing points at the secret, so it could never be removed from the app: take it back.
        return Err(match entry.delete_credential() {
            Ok(()) => e,
            Err(k) => format!("{e} (the key also stays in the system keyring: {k})"),
        });
    }
    Ok(credential)
}

pub fn remove_credential(index: &Path, id: &str) -> Result<(), String> {
    let _one_at_a_time = INDEX_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let credentials: Vec<Credential> = read(index)?;
    if !credentials.iter().any(|c| c.id == id) {
        return Err(format!("unknown key id {id:?}"));
    }
    let entry = keyring_entry(id)?;
    // Index first: it must never name a secret that is gone. If the keyring then fails, put the
    // entry back so the user still sees the key and can try again.
    let kept: Vec<Credential> = credentials.iter().filter(|c| c.id != id).cloned().collect();
    write(index, &kept)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => {
            let restored = write(index, &credentials).err();
            Err(match restored {
                None => format!("system keyring: {e}"),
                Some(w) => {
                    format!("system keyring: {e} (and the key list could not be restored: {w})")
                }
            })
        }
    }
}

/// The key for `id`, or for the first stored credential when `id` is `None`. The id must be
/// in the index, so a caller cannot use this to read other entries from the keyring.
pub fn secret_for(index: &Path, id: Option<&str>) -> Result<String, String> {
    let credentials: Vec<Credential> = read(index)?;
    let credential = match id {
        Some(id) => credentials.iter().find(|c| c.id == id),
        None => credentials.first(),
    }
    .ok_or_else(|| match id {
        Some(id) => format!("unknown key id {id:?}"),
        None => "No API key stored yet.".to_string(),
    })?;
    keyring_entry(&credential.id)?
        .get_password()
        .map_err(|e| format!("system keyring: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("a2view-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir.join("nested").join("file.json")
    }

    #[test]
    fn key_shape() {
        assert_eq!(validate_key("  aaa.b-b_b.ccc \n"), Ok("aaa.b-b_b.ccc"));
        for bad in [
            "",
            "aaa.bbb",
            "aaa..ccc",
            "a.b.c.d",
            "aaa.b b.ccc",
            "aaa.bbb.cc/c",
        ] {
            assert!(validate_key(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn json_files_round_trip_and_default_when_missing() {
        let path = temp_file("roundtrip");
        assert_eq!(read::<Settings>(&path), Ok(Settings::default()));
        let settings = Settings {
            ui_pack: "explorer".into(),
            additional_options: true,
        };
        write(&path, &settings).unwrap();
        assert_eq!(read::<Settings>(&path), Ok(settings));

        // Settings saved before the additional options existed still load, with them off.
        std::fs::write(&path, r#"{ "uiPack": "explorer" }"#).unwrap();
        assert!(!read::<Settings>(&path).unwrap().additional_options);

        std::fs::write(&path, "{ not json").unwrap();
        assert!(read::<Settings>(&path).is_err());
    }

    #[test]
    fn rejects_bad_input_before_touching_the_keyring() {
        let index = temp_file("reject");
        assert!(add_credential(&index, "  ", "aaa.bbb.ccc").is_err());
        assert!(add_credential(&index, "Main", "not-a-key").is_err());
        assert!(remove_credential(&index, "nope").is_err());
        assert!(secret_for(&index, None).is_err());
        assert!(!index.exists());
    }

    #[test]
    fn more_key_shapes() {
        let jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
        assert_eq!(validate_key(jwt), Ok(jwt));
        for bad in [
            ".aaa.bbb",
            "aaa.bbb.",
            "aaa.bbb.ccc=",
            "aaa.bbb.c+c",
            "aaa.bbb.ccé",
        ] {
            assert!(validate_key(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    /// Packs read these through settings_get and credentials_list, so the names are a contract,
    /// and a credential must never carry more than its id and label.
    #[test]
    fn what_packs_see_is_camel_case_and_holds_no_secret() {
        let settings = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(
            settings,
            serde_json::json!({ "uiPack": "classic", "additionalOptions": false })
        );
        let credential = Credential {
            id: "1a".into(),
            label: "Main".into(),
        };
        assert_eq!(
            serde_json::to_value(&credential).unwrap(),
            serde_json::json!({ "id": "1a", "label": "Main" })
        );
    }

    #[test]
    fn unknown_ids_and_bad_labels_are_refused_without_the_keyring() {
        let index = temp_file("unknown");
        let stored = vec![Credential {
            id: "1a".into(),
            label: "Main".into(),
        }];
        write(&index, &stored).unwrap();
        assert!(
            !index.with_extension("tmp").exists(),
            "temp file left behind"
        );

        let error = secret_for(&index, Some("2b")).unwrap_err();
        assert!(error.contains("unknown key id"), "{error}");
        assert!(remove_credential(&index, "2b").is_err());
        assert!(add_credential(&index, &"x".repeat(65), "aaa.bbb.ccc").is_err());
        assert_eq!(read::<Vec<Credential>>(&index).unwrap(), stored);

        // A corrupt index is an error, never read as "no keys".
        std::fs::write(&index, r#"{ "id": "1a" }"#).unwrap();
        assert!(read::<Vec<Credential>>(&index).is_err());
        assert!(secret_for(&index, None).is_err());
    }

    /// Needs a desktop session with a keyring, so it is skipped in CI:
    /// `cargo test -p a2view -- --ignored keyring`
    #[test]
    #[ignore]
    fn keyring_round_trip() {
        let index = temp_file("keyring");
        let added = add_credential(&index, "Test key", "aaa.bbb.ccc").unwrap();
        assert_eq!(
            read::<Vec<Credential>>(&index).unwrap(),
            vec![added.clone()]
        );
        assert_eq!(secret_for(&index, None).unwrap(), "aaa.bbb.ccc");
        assert_eq!(secret_for(&index, Some(&added.id)).unwrap(), "aaa.bbb.ccc");
        remove_credential(&index, &added.id).unwrap();
        assert!(secret_for(&index, Some(&added.id)).is_err());
        assert!(keyring_entry(&added.id).unwrap().get_password().is_err());
    }
}
