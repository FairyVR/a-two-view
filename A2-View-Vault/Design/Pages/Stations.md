# Stations

Built 2026-11-12 on `claude/classic-remaining-pages`. Source: saved public dashboard nodes
0, 5, 20, 33, 34, 35, 36, 38, 39, chunks `CRA6HHp-` (station menu), `Cw4MeoCt` (tab) and
`zocqsZPm` (date and JSON helpers), read as text. Nothing was executed; no live API calls.
Files: `pages/stations.js`, `pages/station-*.js` (not `station-customization.js`, which is the
config group's), `pages/server-events.js`, `pages/admin-settings.js`, `stations.css`.

## Official layout and data

- **Stations table** (node 34): rows open `/fleets/:id/stations/:station_id`.
- **Station layout** (node 5): loads `station.get` (flat station object); 404 "Station not
  found". Menu: **STATION** + name (links to the overview), Customization `mdi:palette`, Match
  History `mdi:stadium`, Server Events `mdi:text-long`, Admin Settings `mdi:security`. Slugs are
  the label lower-cased with dashes. Tabs are hidden by scope (`fleet_config:read`,
  `server_event:read`, `admin`).
- **Overview** (node 35): fleet mockup image, **Welcome to** + name (gradient from the
  station's `config.primary_color`/`secondary_color` when both are set), table **Name / Started
  (relative) / Region / IP / Session ID (or -) / Version (or -) / Online chip / Restart**.
  Restart (scope `station:write`) asks "Please Confirm … autorestart is enabled." and sets
  `config.manualResetTrigger` to a random 1–1000 with `station.config.set`. The same function
  also sends `station.config.delete` with an empty list (the original config it diffs against is
  never loaded) and re-reads `station.config.get?include_fleet_config=true` into a value the page
  never shows. There is no config editor on this page.
- **Admin Settings** (node 36): **Station Admin Settings**; **Delete Station** (ghost error;
  confirm "This will also delete all server events and API keys associated with this station.
  This does not stop the server from running. This action cannot be reversed.") →
  `station.delete`; **Migrate To Fleet** `mdi:folder-move` → node 0 **Move Station** dialog:
  text, **Fleet Name** select of `fleet.list` (no params) sorted by name, Cancel / Move Station →
  `station.update` `{ fleet_id, ensure_name_is_unique: true }`. Both return to the stations table.
- **Match History** (node 38): `events.station` with `event_type: "gamemode_stopped"`,
  `page_size: 200`; each `event_data` is parsed. "200 most recent matches in this station.",
  "Worst values in each column are highlighted". One card per match: `slot_id` - date (relative),
  Reason for Stop `event_trigger`, Duration `frames_total / fps / 1000` as "Xm Ys", Scores a - b;
  **Player Stats** + Copy Player Names (newline-separated) and columns Player / OS Version /
  Device Type (three Quest ids mapped to names) / Client FPS / MI / Packet Loss In/Out % /
  Bandwidth In/Out (Kbps) / Jitter / Duration; worst = lowest FPS, highest of the rest;
  **Server Stats** Total Frames / Frames Skipped / Slow Frames / Slow Frame Avg ms / Slow Frame
  Max ms / FPS; then a **Full JSON** accordion.
- **Server Events** (node 33 fleet, node 39 station): **Server Events**, "Raw view of all events
  that have been uploaded by the server.", refresh (back to page 1), a players-over-time line
  chart (Chart.js), table **Timestamp / Station (station id, links to the station) / Event Type /
  Players (`playerName`s) / Event Data (pretty JSON, 10rem scroll)**, paginator. Page sizes:
  fleet 4–128, station 8–512, default 16. Error: "Failed to load data. This is likely a
  permissions issue."
- **Fleet Admin Settings** (node 20): **Change Fleet Name** card: input (placeholder = name,
  3–25), **Update Name** `mdi:rename`, disabled unless 3 < length < 25, red hints; confirm →
  `fleet.update` `{ fleet_name }`; reload if the answer has `success`, otherwise "Invalid Name"
  alert. **Delete Fleet** `mdi:trash` (scope `global:fleet:delete`) with a confirm listing the
  data lost → `fleet.delete`, then go to `/`. Node 20 also fetches `roles.list` into a variable
  nothing reads: dead code, not mirrored.

## Differences in classic

- Every tab and button is shown whatever the key's scopes; the server's 401 is shown instead.
- No mockup image on the overview (the fleet overview leaves it out too). Restart sends only the
  `station.config.set`; the empty delete and the unused re-read are skipped.
- Server events: no chart (needs a chart library; classic has no dependencies). The pager is
  Previous / Page n of m / Next plus an "Events per page" select. The **fleet** page cannot page:
  the registry's `events.fleet` has no `page`/`page_size` params, so it shows the API's default
  first page with no pager. The server's error message is shown instead of the generic text.
- Deleting a station or a fleet needs "confirm" typed (house rule). Move Station preselects the
  current fleet (the official select starts empty and would send `fleet_id: ""`).
- Worst values are bold as well as coloured, with a title, so they are not colour-only.
- Response shapes for `station.get`, `events.*`, `fleet.update` come from the official code and
  the registry examples; `fleet.update`, `fleet.delete`, `station.delete` are unverified live.
