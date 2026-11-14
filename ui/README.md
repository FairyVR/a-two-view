# UI packs

A UI pack is one folder here. The app shows exactly one pack in its main window, and the
user can switch between them. Packs are how very different interfaces live side by side.

```
ui/
  classic/     default pack; mirrors the official A2 dashboard
  explorer/    browse and call every API endpoint by hand
  modbench/    moderation workstation: report queue, ban, unban, edit bans, dismiss
  roster/      roles and people: edit roles and permissions, bulk add, a player's roles
  stationcontrol/  station status, restart, quick controls, every setting with one Save
  pocket/      phone-style: ban, unban, dismiss reports, announcement, restart
  wallboard/   big-screen live view for a TV or second monitor (display only)
  bulktools/   do one thing to many: settings template to many stations (dry run, snapshot, revert), bulk ban or role by username
  fleetsetup/  copy fleet settings and roles from one fleet to another; edit name, description, colours, logo, access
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

## Previewing a pack without the app

```sh
python3 tools/preview/preview.py        # then open http://127.0.0.1:8765/<pack>/index.html
```

This serves `ui/` to an ordinary browser and stands in for the app's commands with fake
data from `tools/preview/fixtures/*.json` (one entry per endpoint id; a key like
`events.station?event_type=netvars` answers only calls with those params). No build, no API key.
Writes are not sent anywhere: they are listed at the bottom of the page, along with mistakes
such as a param the registry does not know. Add `?nokeys` to see the no-key state, `?deny=roles.list,events.fleet` to make those endpoints
refuse as a weaker key would, `?options` to turn the additional options on, and
`?do=click:<selector>;;type:<selector>=<text>` to run steps before a headless screenshot
(`?settle` just waits for the page to finish drawing). It does not
apply the app's content security policy, so check the pack in the real app before merging.

Rules the app enforces:

- **Scripts and styles must be files in the pack.** The content security policy blocks
  inline `<script>`, inline `style=""`, and anything loaded from the network.
- **No network access.** A pack cannot `fetch` the API or anything else, submit a form, or
  navigate the window to another site. It asks the app.
- A pack must offer a way to open the app's settings window (`settings_open`). That window
  switches packs, opens the official dashboard and the key window, and holds the additional
  options, so a broken pack cannot strand the user.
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
| `settings_get` | | `{ uiPack, additionalOptions }`. `additionalOptions` is off unless the user turned it on in the settings window; while it is off, hide actions that are hard to undo (delete fleet, move or delete station, restart) |
| `settings_update` | `{ patch: { uiPack? } }` | The new settings. Changing `uiPack` reloads the window into that pack |
| `ui_packs_list` | | `[{ id, name, description, contract }]` |
| `settings_open` | `{ section? }` | Opens the app-owned settings window; `section: "data"` opens it at "Your data" |
| `dashboard_open` | | Opens the official dashboard site in its own window |
| `fleet_logo` | `{ fleetId }` | The fleet's logo as a `data:image/…` URL, or `null`. Only fleets already seen in an API answer (`fleet.list`, `fleet.get`) have one: the app fetches the address the API gave, never one from the pack |

`endpoint_call` details:

- `params` is one object for both path and query values, keyed by the names in the
  registry entry, e.g. `{ fleetId: "…", page: 2 }`. Values are text, numbers or booleans.
- `credentialId` picks a stored key. Leave it out to use the first one.
- An HTTP error is **not** a rejection: you get `ok: false` with the `status` and the API's
  error body in `data`. The promise rejects only when no request could be made (unknown
  endpoint, missing required param, no key stored, network down).
- `data` is the parsed JSON body, or the raw text if the body was not JSON. It is the
  API's own shape, so its fields are snake_case (`fleet_id`, `station_name`) even though
  the command envelope around it is camelCase.
- A missing permission comes back as **401** with `data.error_name === "Invalid Permissions"`.
  Never hide anything on a guess about scopes. Hiding a section is fine once a read for it
  has answered 401; let the server answer for writes.

## What a pack can never do

- See an API key. Packs get an id and a label; the key stays in the OS keyring.
- Add or remove keys. Only the app-owned key window can.
- Choose the URL a request goes to. Routes come from the registry and the host is fixed.

`crates/app/capabilities/pack.json` is the authoritative list of what a pack may call, and
the tests in `crates/app/src/main.rs` check these limits.

## How much a pack is trusted

A lot. A pack cannot see a key, but it can **use** every stored key: any read or write the
key allows, with no prompt from the app. The second-click confirmation in `explorer` is the
pack being polite, not the app enforcing anything.

It follows that a pack that can write a fleet's config could also point that fleet's logo at
a server of its choosing, and `fleet_logo` would then fetch it. That adds nothing such a pack
cannot already do: fleet configs are public through `fleet.list`, so it could publish data
there directly.

So today every pack must live in this repo and go through review. Loading packs from
anywhere else stays off until writes are confirmed by an app-owned prompt.

## If a pack is broken

A pack that fails to load before its Settings button works can still strand the user (the
settings window is opened from the pack). To get out, close the app and delete
`settings.json` from the app's config folder (`~/.config/io.github.fairyvr.a2view/` on
Linux). The app starts in `classic` again.

## Changing the contract

Adding a command or an optional field is fine. Removing or changing one breaks existing
packs: bump `CONTRACT` in `crates/app/src/main.rs` and update every `pack.json`.
