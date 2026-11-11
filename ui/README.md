# UI packs

A UI pack is one folder here. The app shows exactly one pack in its main window, and the
user can switch between them. Packs are how very different interfaces live side by side.

```
ui/
  classic/     default pack; will mirror the official A2 dashboard
  explorer/    browse and call every API endpoint by hand
  _app/        app-owned pages (the API key window). Not a pack.
```

## Making a pack

1. Create `ui/<id>/` where `<id>` is lowercase letters, digits and dashes.
2. Add `pack.json`:
   ```json
   { "name": "My UI", "description": "One line about it.", "contract": 1 }
   ```
3. Add `index.html`. Plain HTML/CSS/JS works with no build step. If you use a framework,
   commit its built output here; the app only serves static files.
4. `cargo run -p a2view` and pick the pack from any pack's UI switcher.

Rules the app enforces:

- **Scripts and styles must be files in the pack.** The content security policy blocks
  inline `<script>`, inline `style=""`, and anything loaded from the network.
- **No network access.** A pack cannot `fetch` the API or anything else. It asks the app.
- A pack must offer a way to switch packs (`ui_packs_list` + `settings_update`), or the user
  is stuck in it.
- Treat everything from the API as untrusted text: use `textContent`, not `innerHTML`.

## Contract version 1

Call commands with `window.__TAURI__.core.invoke(name, args)`. Each returns a promise that
rejects with a message string on failure. Argument and result fields are camelCase.

| Command | Arguments | Result |
| --- | --- | --- |
| `registry_list` | | Every endpoint: `id`, `name`, `description`, `category`, `method`, `path`, `params[]`, `permission`, `status`, examples, `notes` |
| `endpoint_call` | `{ endpointId, credentialId?, params?, body? }` | `{ ok, status, data, durationMs }` |
| `credentials_list` | | `[{ id, label }]` |
| `credentials_manage` | | Opens the app's API key window |
| `settings_get` | | `{ uiPack }` |
| `settings_update` | `{ patch: { uiPack? } }` | The new settings. Changing `uiPack` reloads the window into that pack |
| `ui_packs_list` | | `[{ id, name, description, contract }]` |
| `dashboard_open` | | Opens the official dashboard site in its own window |

`endpoint_call` details:

- `params` is one object for both path and query values, keyed by the names in the
  registry entry, e.g. `{ fleetId: "…", page: 2 }`. Values are text, numbers or booleans.
- `credentialId` picks a stored key. Leave it out to use the first one.
- An HTTP error is **not** a rejection: you get `ok: false` with the `status` and the API's
  error body in `data`. The promise rejects only when no request could be made (unknown
  endpoint, missing required param, no key stored, network down).
- `data` is the parsed JSON body, or the raw text if the body was not JSON.
- A missing permission comes back as **401** with `data.error_name === "Invalid Permissions"`.
  Never hide an action because you guess the key lacks a scope; let the server answer.

## What a pack can never do

- See an API key. Packs get an id and a label; the key stays in the OS keyring.
- Add or remove keys. Only the app-owned key window can.
- Choose the URL a request goes to. Routes come from the registry and the host is fixed.

`crates/app/capabilities/pack.json` is the authoritative list of what a pack may call, and
the tests in `crates/app/src/main.rs` check these limits.

## Changing the contract

Adding a command or an optional field is fine. Removing or changing one breaks existing
packs: bump `CONTRACT` in `crates/app/src/main.rs` and update every `pack.json`.
