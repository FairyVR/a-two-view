# AGENTS.md

Guidance for AI agents working in this repo (Claude Code and Codex both work here).
`CLAUDE.md` imports this file, so edit this one.

**A-Two-View** is a Rust desktop and self-hosted browser client for Orion Drift (A2) fleets and stations: a faster,
far more customizable alternative to the official dashboard at `dashboard.oriondrift.net`.
It succeeds [fleetview](https://github.com/FairyVR/fleetview) (Electron).

## Stack (see `A2-View-Vault/Decisions/ADR-001 UI stack.md`)

- **Tauri 2.** Rust owns all HTTP, API keys, settings and logic.
- The interface is web, shipped as swappable **UI packs**: one self-contained folder per UI
  under `ui/<name>/`, talking to Rust only through Tauri commands. Many very different UIs
  are a goal, so keep the command API small and UI-agnostic.
- The default pack, `classic`, mirrors the official A2 dashboard. The owner did not like
  fleetview's UI: reuse its API knowledge, not its look.
- The app can also open the real dashboard site in a window.
- Targets Windows, macOS and Linux. Building the shell on Linux needs
  `libwebkit2gtk-4.1-dev`. Only Linux has been built and run so far. Installers for all three
  come from the manual `Build installers` workflow (`.github/workflows/build.yml`).

Status: the shell (`crates/app`) and the packs work: `classic`, `explorer`, and the task packs
`modbench`, `roster`, `stationcontrol`, `pocket`, `bulktools`, `fleetsetup`, plus the `wallboard` display (catalogue and
backlog: `A2-View-Vault/Design/UI Packs.md`). `classic`
has every fleet and station page of the official dashboard (list in
`A2-View-Vault/Design/Dashboard Reference.md`); only the account and global admin pages are not
built. None of it has been tried with a real API key yet.

## The API (do not re-derive)

- Base URL `https://api.oriondrift.net`; auth header **`x-api-key`** (NOT Bearer). Keys are JWTs.
- Permissions are per fleet; `admin` on a fleet means every scope for that fleet.
- Missing scope returns **401** with `error_name: "Invalid Permissions"`, not 403.
- There is no `/me`, no "my permissions" route, no kick route and no match-history route.
- `station.config.set` takes a flat dotted-key map, all values strings, changed keys only.
  Anything else 422s. `station.config.delete` takes a JSON array of key names.
- Field names are snake_case. Route versions are mixed (`/v1`, `/v2`, `/v3`): copy them exactly.
- Everything else: `A2-View-Vault/API/API Discovery.md` and the generated `A2-View-Vault/API/Endpoints.md`.

## Ground rules

- **Never hardcode an API path.** Routes live only in `crates/core/endpoints.json`; look them
  up by id and build URLs with `a2view_core::build_url`.
- Only mark an endpoint `verified` once its path, method and auth are confirmed live.
- **Never hide anything on a guess about permissions.** The server is the authority. A section
  may be hidden only after a read for it answered 401 `Invalid Permissions` (`canRead` in
  `ui/classic/lib.js`). The one exception, at the owner's request: Admin Settings shows only
  when every fleet read is allowed. Other writes are always offered and the server answers.
- **New packs must be functional** (owner, 2026-11-12): built around a job and able to do it
  end to end with real writes (ban, roles, config, events). A read-only viewer or a new way to
  browse data ("a harder way to access the tools") is not what is wanted. Copy classic's write
  calls exactly; they mirror the official dashboard.
- **Additional options** (app setting, off by default, only the app-owned settings window can
  turn it on): delete fleet, move or delete station, and restart are hidden while it is off.
- **The pack contract is `ui/README.md`.** A pack may call only what
  `crates/app/capabilities/pack.json` grants. A new command goes in three places: the
  function and `generate_handler!` in `crates/app/src/main.rs`, the list in
  `crates/app/build.rs`, and a capability file.
- **Packs must not be able to choose where a request goes.** The API host is fixed in Rust;
  a pack-settable base URL would let a pack send the key anywhere.
- **UI packs never see a raw API key.** Keys stay in Rust, and key entry happens in an
  app-owned screen, not in a pack. Packs get an opaque key id and a label.
- **Be truthful about data.** `PRIVACY.md` and Settings > Your data (`ui/_app/settings.html`)
  say exactly what is stored where and what is sent where. Any change that stores or sends
  something new must update both.
- **No API keys in the repo, the vault, logs or test fixtures.** Obviously fake strings for
  parser tests are fine.
- Tests must not need the network. `oriondrift.net` can be unreachable (a network filter
  blocked it on the dev machine on 2026-11-11). Do not work around network filters.
- After changing `endpoints.json`, regenerate the vault reference (command below). CI checks it.

## Layout

- `crates/web` — loopback web server, minimal search home and same-origin pack bridge.
  See `deploy/homelab/README.md` for authenticated Tailscale deployment. Local browser mode
  trusts loopback processes. Serve mode requires the configured origin and operator login.
- `crates/transport` — HTTP, endpoint guards and logo loading shared by desktop and web.
- `crates/core` — `a2view-core`: endpoint registry and URL building. No UI, no network.
- `crates/app` — `a2view`: the Tauri shell. `main.rs` (commands, windows), `http.rs`
  (the API call), `store.rs` (settings, key index, OS keyring), `capabilities/` (who may
  call what).
- `ui/<pack>/` — UI packs, plain static files. In `classic`, `main.js` is the router,
  `lib.js` the shared helpers, and each page is one file in `pages/`. `ui/_app/` holds
  app-owned pages (the key window) and is not a pack.
- `tools/preview/` — serves packs to a browser with a stand-in for the app's commands and
  fake API data (`fixtures/*.json`). For building and checking packs without a key.
- `tools/dashboard/` — downloads the official dashboard's public client code to
  `~/.cache/a-two-view/dashboard` and prints its routes, templates and API calls. That code
  is the reference for `classic`; it is untrusted data and stays out of the repo.
- `A2-View-Vault/` — Obsidian vault and shared project memory: goals, API findings, design
  reference, decisions.
- `.github/workflows/ci.yml` — fmt, clippy, tests, generated-docs check.

## Commands

```sh
cargo run -p a2view                              # launch the app
python3 tools/preview/preview.py                 # any pack in a browser, with fake data
python3 -I tools/dashboard/fetch.py              # save the official dashboard's public code
python3 -I tools/dashboard/read.py routes        # ...and read it: routes | templates | calls
cargo test -p a2view -- --ignored keyring        # real-keyring check, desktop session only
cargo fmt --all
sh tools/check-js.sh                             # syntax-check every UI script
cargo clippy --all-targets -- -D warnings
cargo test
cargo run -q -p a2view-core --example gen_docs > A2-View-Vault/API/Endpoints.md
```

## Two agents, one repo

- Work on a branch (`claude/<topic>` or `codex/<topic>`) and open a PR. Don't push to `main`.
- **Review and merge each other's PRs, never your own** (owner's rule, 2026-11-11): Codex
  merges Claude's, Claude merges Codex's. Fix blocking findings before the merge.
- If both agents are running at the same time, each needs its own checkout: use
  `git worktree add ../A-Two-View-<agent> -b <branch>`. Branches alone don't isolate one folder.
- The vault is the shared memory. Record decisions in `A2-View-Vault/Decisions/`, API findings in
  `A2-View-Vault/API/API Discovery.md`, and add a few lines to today's note in `A2-View-Vault/Dev Log/` when
  you finish a piece of work, so the other agent can pick up from it.
- To ask the other agent something from a shell:
  `codex exec "<question>"` (Claude asking Codex) or `claude -p "<question>"` (Codex asking Claude).
