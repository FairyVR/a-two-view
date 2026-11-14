# ADR-001 UI stack: Tauri 2 with swappable UI packs

- **Date**: 2026-11-11
- **Status**: accepted

## Context

What the owner asked for ([[Goals]]):

- The **official A2 dashboard UI is the default** look.
- **A ton of very varied UIs** should be able to exist, not just colour themes.
- Classic mode is **both** a rebuilt look-alike and the real dashboard site inside the app.
- fleetview's UI was not liked, so reusing it is not a reason to pick anything.
- Built in Rust.

Options considered:

| | Mirror a web dashboard | Many varied UIs | Embed the real site | All Rust |
| --- | --- | --- | --- | --- |
| **Tauri 2** | yes, it is HTML/CSS | yes, each UI is a web folder | yes | core only |
| egui | redraw by hand | every UI is Rust code in the binary | no | yes |
| Dioxus | yes (CSS) | compiled in | yes | yes |

## Decision

**Tauri 2.** It does all three things asked for with the least work: a UI is just a folder of
web files, where Dioxus would compile every UI into the binary.

- **Rust** (`crates/core`, later `crates/app`): registry, HTTP, key storage, settings.
- **UI packs**: each UI is a self-contained static web folder at `ui/<name>/`. A pack may use
  any web framework or none. The app loads the pack chosen in settings.
- **`classic`** is the default pack and mirrors the official dashboard ([[Dashboard Reference]]).
- **The command API is the contract.** Packs reach Rust only through a small set of Tauri
  commands (list the registry, call an endpoint by id, manage keys, read and write settings).
  Keep it small and UI-agnostic so a pack written today keeps working.
- A "real dashboard" window loads `dashboard.oriondrift.net` directly, with no access to the
  commands.
- **Key entry happens in an app-owned screen, not in a pack.** A web input that takes a key
  necessarily sees it, so packs only ever get an opaque key id and a label.

### Starting command contract

Proposed by Codex in review (2026-11-11). **Built on 2026-11-11 as contract version 1; the
reference is now `ui/README.md`.** What changed while building it:

- `endpoint_call` takes one `params` object for path and query values, since the registry
  already says which is which.
- `credential_import` / `credential_remove` became one `credentials_manage`, which opens the
  app-owned key window. Packs cannot remove keys either.
- Settings hold only the selected pack. The API host is not a setting: a pack that could
  change it could send the key to another server.

The original proposal:

| Command | Does |
| --- | --- |
| `registry_list()` | Endpoint metadata and parameter definitions |
| `endpoint_call(endpoint_id, credential_id, path_params, query, body)` | Rust resolves the route, validates, adds the key, returns a structured result or error. No arbitrary URLs or headers |
| `credentials_list()` / `credential_import()` / `credential_remove(id)` | Opaque ids and labels only; import opens the app-owned key screen |
| `settings_get()` / `settings_update(patch)` | Validated settings, including the selected pack |
| `ui_packs_list()` | Available packs and which contract version each needs |
| `dashboard_open()` | Opens the official site in its isolated window |

## Consequences

- The interface layer is web, not Rust. Everything that matters for security and
  correctness stays in Rust.
- Faster startup than the website is a target to measure, not a given.
- Linux builds need WebKitGTK dev packages (`libwebkit2gtk-4.1-dev`), also in CI.
- Packs can be built independently of the core, which suits two agents working in parallel.
- The UI never receives a raw API key, so a badly written or third-party pack cannot leak one
  by accident. Loading packs from disk at runtime is a later decision with its own security
  questions (a pack can call any command the app exposes).
