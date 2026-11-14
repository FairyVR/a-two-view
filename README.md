# A-Two-View

A Rust desktop client for **Orion Drift (A2)** fleets and stations: a faster, far more
customizable alternative to the official dashboard. Successor to
[fleetview](https://github.com/FairyVR/fleetview).

> **Status: early.** The window, key storage, API calls and UI switching work. The default
> UI has the official dashboard's look, the fleet picker and the stations table; the other
> pages are not built yet.

## How it works

- **Tauri 2**: Rust handles every API call and keeps keys out of the interface.
- **UI packs**: the interface is swappable, so very different UIs can exist side by side.
  The default one mirrors the official A2 dashboard.
- **Registry-driven**: every API route is data in
  [`crates/core/endpoints.json`](crates/core/endpoints.json), so a newly found endpoint is
  one JSON entry.

## Layout

| Path | What |
| --- | --- |
| `crates/core` | Endpoint registry and URL building (no UI, no network) |
| `crates/app` | The Tauri desktop shell: window, commands, HTTP, key storage |
| `ui/` | UI packs (`classic`, `explorer`). See [`ui/README.md`](ui/README.md) to make one |
| `A2-View-Vault/` | Obsidian vault: goals, API findings, design reference, decisions |
| `AGENTS.md` | Rules for AI agents working on the repo |

## Developing

Install Rust with [rustup](https://rustup.rs). On Linux, also install WebKit:

```sh
sudo apt install libwebkit2gtk-4.1-dev
```

Then:

```sh
cargo run -p a2view      # launch the app
cargo test
cargo clippy --all-targets -- -D warnings
cargo run -q -p a2view-core --example gen_docs > A2-View-Vault/API/Endpoints.md   # after editing endpoints.json
```

Open `A2-View-Vault/` in Obsidian ("Open folder as vault") for the project notes. Start at `Home`.

## The API

Base URL `https://api.oriondrift.net`, auth header `x-api-key: <key>` (not `Authorization:
Bearer`). Details and gotchas are in [`A2-View-Vault/API/API Discovery.md`](A2-View-Vault/API/API%20Discovery.md).

Never commit an API key.

## License

MIT
