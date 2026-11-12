# Config (Customization pages)

Implemented 2026-11-12 on `claude/classic-remaining-pages`. Source: saved public dashboard
nodes 21, 24, 35, 37, the editor chunk `D7aAEwsz.js` and the helpers in `zocqsZPm.js`, read
as text. No official code was executed and no live API requests were made.

## Official layout and data

- **Fleet** `#/fleets/:id/customization` (node 21): **Customization**, a sticky **Save**
  (top right), the shared editor with `configType: "fleet"`. "You do not have the
  fleet_config:write permission, so this page is read-only" replaces Save without it.
  Reads `fleet.config.get`; writes `fleet.config.set` + `fleet.config.delete` in parallel,
  then reloads and invalidates the fleet layout.
- **Event** `#/fleets/:id/events/:eventId/customization` (node 24): **Event Customization**,
  Save, the editor with `configType: "event"`. `fleetEvents.config.get/set/delete`.
- **Station** `#/fleets/:id/stations/:stationId/customization` (node 37): **Customization**,
  Save (or the station_config:write read-only line), the editor with `configType: "station"`,
  then **Station + Fleet Config** and a JSON code block of `{ ...withFleet, ...stationOwn }`.
  Edits `station.config.get` with `include_fleet_config: false, include_event_config: false`;
  the merged block comes from the same call with `include_fleet_config: true`. Writes
  `station.config.set` + `station.config.delete`, and refetches the merged config.
- Node 35 (station overview) also calls `station.config.get` (`include_fleet_config: true`)
  and `set`/`delete`, but does not use the editor component. `include_fleet_config` and
  `include_event_config` are registry params of `station.config.get` (no gap).
- **Server events read**: each page fetches the latest `netvars` server event
  (`event_type: "netvars", page_size: 1`; the station's for node 37, the event's station or
  else the fleet's for node 24, the fleet's for node 21). Its `event_data` is a JSON string
  `{ config, loadedGamemodes, ... }`: `config` lists every netvar with its default (leaves are
  plain values or `{ value, minValue, maxValue }`), `loadedGamemodes.<mode>.modulestate.
  defaultconfig` lists each gamemode's parameters. Without one the official site falls back to
  a default netvars blob bundled in its code.
- **Load/save shape**: the config is a flat map of dotted keys to strings. On load each value is
  `JSON.parse`d where possible. On save the official site sends the WHOLE map with every value
  `""+value` to `set`, and to `delete` the keys of the loaded config missing from the edited one
  (logged as "Keys to delete" / "New Fleet Config").

### The editor (chunk `D7aAEwsz.js`, component `C`)

An accordion (several open at once, all closed at first):

1. **Privacy and Colors** (fleet only, icon palette): Privacy: switches **Publicly Visible**
   (`is_public`) and **Allowlist-only Fleet** (`is_whitelist`), the "unlisted" explanation,
   "Configure allowlisted players on the Users tab", and an alert sentence for the four
   public/allowlist combinations; **Fleet Description** (`description`), **Logo URL** (`logo`),
   **Primary Color** / **Secondary Color** (`primary_color`, `secondary_color`; a colour picker
   and a hex box).
2. **Board Customization** (sign-text): "District Information Boards", ten Image URL boxes for
   `config.stationConfig.BoardTextureUrl{3,4,5,6,7,8,10,12,13,14}`.
3. **VIP Spaces** (crown): switches for `config.gateKeeperVolumes.{circuitLounge,driftplex,
   complex,office}Locked` (Circuit Lounge, Driftplex, Fieldhouse, Dave's Office), the
   `key_holder_<id>` note when on, and an X to remove the key.
4. **Custom Gamemodes** (plus): slots from a `module_slots` fleet server event, gamemodes from
   the dashboard's own server functions `listCommunityGamemodes` / `getGamemodeData`; writes
   `customgamemodes.<slot>`.
5. **Gamemode Configuration Overrides** (plus; shown with server_event:read): gamemode list
   "name ( N available, M overwritten )", then for the picked one **Reset to Default**,
   **Copy Config** / **Paste Config** (or disabled **Invalid Target**), "Available config values
   for <mode>" and a table **Key / Default / Override Value / X**. Keys are
   `loadedgamemodes.<mode>.modulestate.dashboardconfigoverrides.<param>`, all lower case.
6. **Config NetVars** (plus; shown with config_netvars:write): "Note: These affect all stations
   in this fleet...", one row per netvar already in the config (X, pretty name, value typed by
   its default), and **Add NetVar** search.
7. **Custom Field** (plus; shown with custom_config:write): **Add Field** (Key, Value, Add) and
   **Delete Field** (Key, Delete).

Then **Edit Raw JSON** and a JSON code block of the config. Raw mode: **Back to full editor**,
a disabled **Is Valid JSON** switch, and a textarea applied on change.

## Differences in classic

- One shared editor, `pages/config-editor.js`, exported as `configEditor({...})` (signature in
  its header) plus `stationNetvars(stationId)`. The diff logic is the DOM-free
  `pages/config-diff.js` (`parseConfig`, `flatten`, `configDiff`).
- **Writes send only changed keys** (as AGENTS.md requires), not the whole map, and skip an
  empty set or delete call; "No changes to save." if nothing changed. Nested objects (from the
  raw JSON box) are flattened to dotted keys. Only numbers, booleans and null are parsed on
  load, so JSON or quoted text in a value is never split or unquoted when sent back.
- Every section, Save, and no read-only line are shown whatever the permissions (key scopes
  are unknown; the server decides).
- **Custom Gamemodes is left out**: it needs the dashboard's own server functions, not the API.
  Those keys can still be edited through Custom Field or Edit Raw JSON.
- Netvars: added on 2026-11-12 once `events.fleet` took `event_type`. Station pages and events
  with a station read `events.station`; the fleet page and events without one read
  `events.fleet`, both with `event_type: "netvars", page_size: 1`.
- Ranged netvars (`{ value, ... }`) edit as their value's type; the official editor shows them
  as a JSON text box that does not save edits.
- The allowlist users/roles search on whitelist override values is left out; it is a plain
  text box. The gamemode list is not sorted by recently changed. The JSON code block has no
  copy button.
- After a fleet save the page `refresh()`es (the cached fleet holds the colours); after a
  station save only the merged block reloads.
