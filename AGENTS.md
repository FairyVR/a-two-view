# AGENTS.md

Guidance for AI agents working in this repo (Claude Code and Codex both work here).
`CLAUDE.md` imports this file, so edit this one.

**A-Two-View** is a Rust desktop client for Orion Drift (A2) fleets and stations: a faster,
far more customizable alternative to the official dashboard at `dashboard.oriondrift.net`.
It succeeds [fleetview](https://github.com/FairyVR/fleetview) (Electron).

## Stack (see `vault/Decisions/ADR-001 UI stack.md`)

- **Tauri 2.** Rust owns all HTTP, API keys, settings and logic.
- The interface is web, shipped as swappable **UI packs**: one self-contained folder per UI
  under `ui/<name>/`, talking to Rust only through Tauri commands. Many very different UIs
  are a goal, so keep the command API small and UI-agnostic.
- The default pack, `classic`, mirrors the official A2 dashboard. The owner did not like
  fleetview's UI: reuse its API knowledge, not its look.
- The app can also open the real dashboard site in a window.
- Targets Windows, macOS and Linux. Linux builds of the shell need the WebKit packages
  listed in `README.md`.

Status: `crates/core` exists and is tested. The Tauri shell and `ui/` do not exist yet.

## The API (do not re-derive)

- Base URL `https://api.oriondrift.net`; auth header **`x-api-key`** (NOT Bearer). Keys are JWTs.
- Permissions are per fleet; `admin` on a fleet means every scope for that fleet.
- Missing scope returns **401** with `error_name: "Invalid Permissions"`, not 403.
- There is no `/me`, no "my permissions" route, no kick route and no match-history route.
- `station.config.set` takes a flat dotted-key map, all values strings, changed keys only.
  Anything else 422s. `station.config.delete` takes a JSON array of key names.
- Field names are snake_case. Route versions are mixed (`/v1`, `/v2`, `/v3`): copy them exactly.
- Everything else: `vault/API/API Discovery.md` and the generated `vault/API/Endpoints.md`.

## Ground rules

- **Never hardcode an API path.** Routes live only in `crates/core/endpoints.json`; look them
  up by id and build URLs with `a2view_core::build_url`.
- Only mark an endpoint `verified` once its path, method and auth are confirmed live.
- **Never block an action because permissions are unknown.** The server is the authority.
- **UI packs never see a raw API key.** Keys stay in Rust, and key entry happens in an
  app-owned screen, not in a pack. Packs get an opaque key id and a label.
- **No API keys in the repo, the vault, logs or test fixtures.** Obviously fake strings for
  parser tests are fine.
- Tests must not need the network. `oriondrift.net` can be unreachable (a network filter
  blocked it on the dev machine on 2026-11-11). Do not work around network filters.
- After changing `endpoints.json`, regenerate the vault reference (command below). CI checks it.

## Layout

- `crates/core` — `a2view-core`: endpoint registry and URL building. No UI, no network.
- `vault/` — Obsidian vault and shared project memory: goals, API findings, design
  reference, decisions.
- `.github/workflows/ci.yml` — fmt, clippy, tests, generated-docs check.

## Commands

```sh
cargo fmt --all
cargo clippy --all-targets -- -D warnings
cargo test
cargo run -q -p a2view-core --example gen_docs > vault/API/Endpoints.md
```

## Two agents, one repo

- Work on a branch (`claude/<topic>` or `codex/<topic>`) and open a PR. Don't push to `main`.
- If both agents are running at the same time, each needs its own checkout: use
  `git worktree add ../A-Two-View-<agent> -b <branch>`. Branches alone don't isolate one folder.
- The vault is the shared memory. Record decisions in `vault/Decisions/`, API findings in
  `vault/API/API Discovery.md`, and add a few lines to today's note in `vault/Dev Log/` when
  you finish a piece of work, so the other agent can pick up from it.
- To ask the other agent something from a shell:
  `codex exec "<question>"` (Claude asking Codex) or `claude -p "<question>"` (Codex asking Claude).
