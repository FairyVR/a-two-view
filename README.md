# A-Two-View

A Rust desktop client for **Orion Drift (A2)** fleets and stations: a faster, far more
customizable alternative to the official dashboard. Successor to
[fleetview](https://github.com/FairyVR/fleetview).

> **Status: early.** The window, key storage, API calls and UI switching work. The default
> UI has every fleet and station page of the official dashboard; only the account and global
> admin pages are not built. None of it has been tried with a real API key yet.

## Browser and homelab

The web app opens the Classic fleet dashboard. The cog at the bottom right opens search,
interface presets, and the other tool packs. Run `cargo run --locked -p a2view-web` from
the repository root and open <http://127.0.0.1:8766>. See the [private homelab deployment
guide](deploy/homelab/README.md) for a live API key, Tailscale access, and a Homepage tile.

## Desktop app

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
| `crates/web` | Classic browser landing, advanced tools, and private HTTP bridge |
| `crates/transport` | Shared API client, endpoint guards, and fleet logos |
| `crates/app` | The Tauri desktop shell: window, commands, HTTP, key storage |
| `ui/` | UI packs: `classic` (the default), `explorer`, `modbench`, `roster`, `stationcontrol`, `pocket`, `bulktools`, `fleetsetup`, `wallboard`. See [`ui/README.md`](ui/README.md) to make one |
| `tools/preview` | Serves any pack to a browser with fake data, no app build or key needed |
| `tools/dashboard` | Saves and reads the official dashboard's public code, the reference for `classic` |
| `A2-View-Vault/` | Obsidian vault: goals, API findings, design reference, decisions |
| `AGENTS.md` | Rules for AI agents working on the repo |

## Developing

Install Rust with [rustup](https://rustup.rs). On Linux, also install WebKit:

```sh
sudo apt install libwebkit2gtk-4.1-dev
```

Then:

```sh
cargo run -p a2view                             # launch the app
python3 tools/preview/preview.py                # or try a pack in a browser with fake data
cargo test
node --test ui/tests/*.test.mjs
python3 -I -m unittest discover -s tools/tests
sh tools/check-js.sh                            # syntax-check every UI script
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

## Your data

Keys stay in your system keyring, settings stay on your computer, and your key is only
ever sent to Orion Drift's API. Details: [PRIVACY.md](PRIVACY.md), also shown in the app
under Settings > Your data.

## Installers for Windows, macOS and Linux

GitHub > Actions > **Build installers** > Run workflow. It builds a Windows installer (`.exe`),
a macOS app and disk image (`.dmg`) and Linux packages (`.deb`, `.AppImage`), and keeps them
as downloadable artifacts of that run, visible only to people with access to this repository.

They are not code-signed yet, so Windows SmartScreen and macOS Gatekeeper warn the first time
(Windows: More info > Run anyway; macOS: right-click the app > Open).
