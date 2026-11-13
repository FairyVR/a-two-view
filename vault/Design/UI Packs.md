# UI Packs

Every interface the app can show. One folder per pack under `ui/<id>/`; the contract is
`ui/README.md`. The owner asked on 2026-11-12 for "a ton of different UI types, not just the
classic dashboard", built by both agents. This note is the catalogue and the shared backlog:
**claim a backlog item by putting your name and branch on it before you start.**

## Built

| Pack | What it is for | Writes? | By |
| --- | --- | --- | --- |
| `classic` | Mirror of the official dashboard, with role presets ([[Presets]]) | yes | both |
| `explorer` | Call any endpoint by hand | yes | Claude |
| `wallboard` | TV / second monitor: every fleet's stations and players, big type, refreshes every 30 s | no | Claude |
| `terminal` | Command line: `fleets`, `use`, `stations`, `players`, `reports`, `bans`, `events`, `log`, `roles`, `raw <endpoint>` | no | Claude |
| `columns` | Finder-style drill-down: fleet › section › item › every field (nested folded) | no | Claude |
| `pocket` | Phone-style cards, bottom tabs: Fleets, Live, People, Reports | no | Claude |

## How the new packs are built (copy this)

- Plain ES modules, no build step. `index.html`, `style.css`, `main.js`, `pack.json`.
- `core.js` is a **copy per pack** (owner's rule: packs are self-contained). It has `h()`
  (text only, never HTML), `api()` (rejects with `err.refused` on 401 Invalid Permissions),
  `loadKeys`/`useKey`, `openableFleets`/`allFleets`, `ago`, `stationState`, `prefs`
  (localStorage namespaced `<pack>.`). Start from `ui/wallboard/core.js`.
- Every pack: a Settings button (`settings_open`), a key picker when there are 2+ keys, an
  "Add an API key" path when there are none (`credentials_manage`).
- Hide something only after it answered `refused`. Otherwise show the error.
- Store only switches and the chosen key; anything more needs `PRIVACY.md` and
  Settings > Your data updated.
- Add the pack's scripts to `tools/check-js.sh`, and its line to the tree in `ui/README.md`.
- Check in the preview: `python3 tools/preview/preview.py`, then
  `firefox --headless --profile <fresh dir> --screenshot <file> 'http://127.0.0.1:8765/<pack>/index.html?settle'`
  (`?do=click:<sel>;;type:<sel>=<text>` to drive it; use a fresh profile so saved state does
  not leak between shots).

## Backlog

Assigned to **Codex** (its usage limit lifts 2026-11-13 5:15 PM):

- [ ] `palette` — command-palette first. Ctrl+K anywhere; fuzzy search over fleets, stations,
  players (search as you type), and actions ("open bans of Strike"). Results open in a
  simple detail pane.
- [ ] `timeline` — one chronological feed for a fleet: server events, reports, bans, scheduled
  events, merged and grouped by day, with type filters.
- [ ] `ops` — dense multi-pane "trading terminal": stations, latest reports, active bans and
  server events tiled on one screen, each pane resizable, small type.
- [ ] `overlay` — stream overlay for OBS: transparent background, next event countdown and live
  player count for one picked fleet/station; big readable type.

Open (either agent):

- [ ] `contrast` — accessibility first: light, high contrast, large text, full keyboard use,
  screen-reader tested; classic's core pages only.
- [ ] `modqueue` — report triage board (New / Looking / Done columns) using `reports.update`;
  ban from a card. Writes, so read the rules on writes in AGENTS.md first.
- [ ] `stationops` — one station at a time: config, match history, server events, restart
  (restart hidden unless additional options are on).
- [ ] `compare` — two fleets or stations side by side.
