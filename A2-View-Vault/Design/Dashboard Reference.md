# Official Dashboard Reference

What `https://dashboard.oriondrift.net` looks like and how it is organised, so the `classic`
UI pack can match it. Captured 2026-11-11 from the site's **public client bundle** (the
JavaScript and CSS any visitor downloads). No login was used, so layouts and labels are
exact but nothing here has been seen with real data on screen.

## Stack

SvelteKit + Tailwind + **Skeleton UI v2**, custom theme `a2-theme`, always dark mode
(`<html class="dark">`). Icons are Material Design Icons loaded through Iconify. Colours and
sizes: [[Theme Tokens]].

## Pages

34 routes. Tick = built in the `classic` pack. `classic` also has two pages the official site
does not: the Mod desk and Event desk of the role presets ([[Presets]]).

| Route | Page | In classic |
| --- | --- | --- |
| `/` | Fleet picker (or "Please Login") | yes |
| `/fleets/[fleet_id]` | Fleet overview | yes |
| `/fleets/[fleet_id]/stations` | Stations table | yes |
| `/fleets/[fleet_id]/stations/[station_id]` | Station overview: [[Stations]] | yes |
| `…/stations/[station_id]/customization` | Station config: [[Config]] | yes |
| `…/stations/[station_id]/match-history` | Match history | yes |
| `…/stations/[station_id]/server-events` | Station server events | yes |
| `…/stations/[station_id]/admin-settings` | Station admin (move station, …) | yes |
| `/fleets/[fleet_id]/customization` | Fleet config | yes |
| `/fleets/[fleet_id]/players` and `/players/[user_id]` | Players, player detail: [[People]] | yes |
| `/fleets/[fleet_id]/roles` and `/roles/players` | Roles, players by role | yes |
| `/fleets/[fleet_id]/events`, `/events/[event_id]`, `/events/[event_id]/setup` | Scheduled events: [[Events]] | yes |
| `/fleets/[fleet_id]/events/[event_id]/customization` | Event config | yes |
| `/fleets/[fleet_id]/server-events` | Fleet server events | yes |
| `/fleets/[fleet_id]/moderation` (+ `/bans`, `/reports`) | Moderation: [[Moderation]] | yes |
| `/fleets/[fleet_id]/admin-settings` | Fleet admin settings | yes |
| `/account` | API keys, session keys, grants | no API for it |
| `/admin` (+ `audit-log`, `debug-log`, `global-roles`, `global-users`, `leaderboard`) | Global admin | |
| `/api-developer-terms-of-use`, `/auth/meta`, `/error_logging_in`, `/user/logout` | Sign-in plumbing | not needed |

## Frame

**App bar** (`surface-800`, padding 1rem, three columns):

- Left: logo, then **"ORION DRIFT STATION DASHBOARD"** (bold, uppercase, 1.25rem). On narrow
  windows it shortens to "STATION DASHBOARD", then to the logo alone.
- Right: `Global Admin` (small ghost-primary button, admins only), `Logout`, then the
  username and avatar linking to `/account`. Below 640px these collapse into a menu.

In `classic` the right side holds the key picker (only with two or more keys) and a
Settings button. Settings opens the app's own window (official dashboard, API keys, UI
switch, additional options), which no UI pack owns. The fleet picker says "Welcome to the
Dashboard Suite!" instead of the user's name.

**Fleet tab strip** (under the app bar on every fleet page; centred, 1px `surface-500`
bottom border; below 1280px it becomes an "Open Fleet Menu" drawer):

| Tab | Icon | Scope that shows it |
| --- | --- | --- |
| (home icon, goes to `/`) | `mdi:home` | |
| `FLEET` + fleet name in a gradient | | |
| Stations | `mdi:server` | `station:read` |
| Customization | `mdi:palette` | `fleet_config:read` |
| Players | `mdi:account` | `user_data:read` |
| Roles | `mdi:key` | `role:read` |
| Events | `mdi:trophy` | `fleet:join` |
| Server Events | `mdi:text-long` | `server_event:read` |
| Moderation | `mdi:account-alert` | `fleet_report:read` or `user_data:read` |
| Admin Settings | `mdi:security` | `admin` |

Each tab has 1rem padding, a soft grey hover, and a 2px `primary-500` bottom border when
selected. The official site hides tabs the user lacks the scope for. An API key's scopes
cannot be looked up, so `classic` asks: each tab's read is tried once, and a tab whose read
answers 401 is hidden. Tabs appear once their answers are in, so none flashes up. Admin
Settings (no read of its own) shows only when every other read is allowed, since `admin`
grants all of them; the owner chose this on 2026-11-12. Station Admin Settings also needs
the additional options. The same goes for the station and moderation tabs.

**Station tab strip** (on station pages, same style): `STATION` + name, then Customization
(`mdi:palette`), Match History (`mdi:stadium`), Server Events (`mdi:text-long`), Admin
Settings (`mdi:security`).

## Page layouts

**Landing (signed out).** Centred: "Station Dashboard" at 1.875rem in a `primary-700` →
`primary-400` gradient, then "Please [Login]". A character illustration sits on the right
on wide screens.

**Fleet picker (`/`).**

1. `Welcome <name>!` (1.875rem; the name in a `primary-500` → `secondary-500` gradient)
2. `Please choose a fleet:`
3. A row with a slide toggle "Only show online fleets" on the left and a refresh button
   (`mdi:refresh`, filled-surface) on the right
4. A thin indeterminate progress bar while loading
5. Table: fleet logo · **Fleet Name** · **Online** · **Player Count**. Rows sorted by name;
   hovering tints the row `primary-500` at 10%; clicking opens the fleet.
   - Online is a blank chip: green if any station is online, red otherwise.
   - Player count is the sum of `player_count` over the fleet's stations.
6. A paginator (8 / 16 / 32 / 64 per page)
7. `Create new Fleet` (large gradient button), for users who may create fleets

Data: `GET /v2/fleets?include_config=true&include_stations=true&include_offline_fleets=<!toggle>&page_size&page`.

**Fleet overview.** Fleet logo, `Welcome to <name> Fleet!` (the name in a gradient made
from the fleet's own `config.primary_color` / `secondary_color`), `Status:` chip, then
`Fleet Config:` as preformatted JSON. Data: `GET /v1/fleets/{fleet_id}`, which the whole
fleet section shares.

**Stations.** Heading `Stations`, an online-only toggle, refresh, then a table:
**Station Name · Started · Region · Version · Online · Players**.

- Sorted newest first by `created`; "Started" is `created` as relative time.
- Online chip: green = online, yellow = online but `disabled` ("Online, but not visible
  in-game"), red = offline.
- Clicking a row opens the station.

**Dialogs** (all in the root layout, opened from the pages above): create fleet, create or
modify role (with a typed "confirm" when the `admin` permission is involved), modify user,
add players to role (single or pasted list), choose roles for player, ban player (reason +
30 min / 1 h / 1 d / 7 d / 30 d / permanent / custom minutes), ban details, ban history,
report details, create event (name, description, duration, start, recurring, announcement
type and location, station), signup data, move station, create API key.

## Differences `classic` keeps on purpose

- No Another Axiom logo or artwork: not ours to ship. Fleet logos are shown: the app fetches
  each from the address the API gives (`fleet_logo`), since packs may not load remote images.
- The fleet picker shows only fleets this key can open by default (`fleet.list` names every
  public fleet for an API key); a switch shows them all.
- "Welcome <name>" uses the API key's label: there is no "who am I" endpoint.
- Status chips carry a text label for screen readers; the official ones are colour only.
- Pages that are not built yet say so and offer the official dashboard in a window.

## Still to capture

The public bundle these notes are read from is saved with `tools/dashboard/fetch.py` (see
[[Building Classic Pages]]). Per-page notes go in `Design/Pages/`. Route-to-file map in the
bundle: `nodes/0` root layout with every dialog; `2`/`3`/`4`/`5` fleet, event, moderation
and station layouts; `19` fleet overview, `20` admin settings, `21` customization, `22`-`25`
events, `26`-`28` moderation, `29`-`30` players, `31`-`32` roles, `33` server events, `34`
stations, `35`-`39` station pages.

- [ ] Screenshots of the signed-in pages with real data, into `Attachments/`, to check
      spacing and the pages below against the real thing
- [ ] Layouts for the unticked pages above (their templates are in the same public bundle)
