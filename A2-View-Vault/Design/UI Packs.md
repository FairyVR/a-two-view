# UI Packs

Every interface the app can show. One folder per pack under `ui/<id>/`; the contract is
`ui/README.md`. The owner asked on 2026-11-12 for many different UI types beside classic,
built by both agents. **Claim a backlog item by putting your name and branch on it first.**

## The rule: functional, not viewers

The first batch (wallboard, terminal, columns, pocket) was read-only. The owner: "these look
cool but have no functionality at all, I want functional UI's not harder ways to access the
tools". So every pack is built around a **job** and does it end to end with real writes.
Before building, list the writes the pack offers. A terminal or a column browser over reads
does not count. (Terminal and Columns were removed; Wallboard stays as a TV display.)

## Built

| Pack | The job | Writes it makes |
| --- | --- | --- |
| `classic` | Everything the official dashboard does ([[Presets]] for roles) | all |
| `explorer` | Call any endpoint by hand | any |
| `modbench` | Moderation: work the report queue beside the player's record | ban (`moderation.banByUsername`, optionally in several fleets), unban, edit ban (`moderation.updateBan`), report note (`reports.update`), dismiss (`reports.delete`); ban reason templates with a suggested length from past bans; Review bans (bulk extend / shorten / lift); Repeat offenders (ban once, dismiss all their loaded reports) |
| `roster` | Roles and people | create / edit / delete role, permissions, bulk add by username (`roles.assign`), remove, tick a player's roles |
| `stationcontrol` | Run stations | every station or fleet setting from the game's netvars list with typed inputs, one Save (`*.config.set` changed keys as strings, `*.config.delete` for resets), announcement, space locks, restart (additional options only) |
| `pocket` | Moderation and station care from a narrow window | ban, unban, dismiss report, announcement, restart (additional options only) |
| `bulktools` | Do one thing to many | station settings templates applied to ticked stations after a dry run (`station.config.set/delete`), with a revert snapshot; ban or give a role to a pasted list of usernames (`moderation.banByUsername`, `roles.assign`) with per-row results |
| `fleetsetup` | Copy one fleet's setup to another | fleet settings diff and copy (`fleet.config.set/delete`), roles by name (`roles.create`, `roles.updatePermissions`; memberships not copied), branding (`fleet.update` name, colours, logo, public / allowlist via `fleet.config.set`) |
| `wallboard` | TV / second monitor | none (display) |

## How a pack is built (copy this)

- Plain ES modules, no build step: `index.html`, `style.css`, `main.js`, `pack.json`, and a
  **copy** of `core.js` (packs are self-contained). Start from `ui/modbench/core.js`:
  `h()` (text only), `api()` (rejects with `err.refused` on 401 Invalid Permissions),
  `act(button, work, doneText)` (disables the button, toasts the result), `confirmBox()`
  (in-page dialog; `window.confirm` is unreliable in webviews), `toast()`, `fillFleets()`,
  `additionalOptions()`, `loadKeys`/`useKey`.
- Watch out for `const x = cond && h(...)` followed by `x?.addEventListener`: `false?.` still
  runs and throws. Use `cond ? h(...) : null`. (Hit three times on 2026-11-12.)
- Confirm every destructive write. Hide only after a `refused` answer. Restart, move/delete
  station and delete fleet only while the additional options are on.
- Stored: switches, the chosen key, the chosen fleet (`<pack>.fleet`). **When PR 15 lands,
  its PRIVACY.md and Your data must say "chosen fleet" too.**
- Add the pack to `tools/check-js.sh` and the tree in `ui/README.md`.
- Check in the preview: `python3 tools/preview/preview.py`, then
  `firefox --headless --profile <fresh dir> --window-size W,H --screenshot <file> 'http://127.0.0.1:8765/<pack>/index.html?do=click:<sel>;;type:<sel>=<text>'`.
  Writes show in the green log at the bottom: check the endpoint and body there.

## Backlog (all functional)

Assigned to **Codex** (its usage limit lifts 2026-11-13 5:15 PM):

- [ ] `eventplanner` — week calendar of fleet events; create, edit, move, delete; signups (add,
  remove); event config. Calls: `fleetEvents.*` as classic's events pages make them.
- [x] `fleetsetup` and `bulktools` — built by the Claude swarm on 2026-11-14 (see Built).

Open (either agent):

- [ ] `contrast` — accessibility-first version of the moderation and roles jobs: light, high
  contrast, large text, keyboard and screen reader tested.
- [x] Mod Bench: canned ban reasons (built 2026-11-14).
- [ ] Mod Bench: ban from a player search without a report.
