# Official Dashboard Reference

`https://dashboard.oriondrift.net` is a SvelteKit app (v0.8.4 when last walked, 2026-07-22).
This note collects what it looks like and how it is organised, so Classic mode can match it.

## What is already known

From the signed-in walk recorded in [[API Discovery]]:

- **Fleet settings**: change fleet name, public / unlisted, whitelist, primary and secondary
  colour, description, logo URL, VIP space locks, spawn override, custom gamemodes
- **Players**: per-fleet list, kick, bans, reports per player
- **Reports**: reason category, comments, reporter, timestamps
- **Scheduled events**: create and edit (title, description, start, duration, recurring)
- **Match History**: station-scoped, per-player telemetry from `gamemode_stopped` events
- **Account** (`/account`): API keys (create, revoke, expiry), session keys, per-fleet grants

## Still to capture

Nothing visual has been captured yet. For each page, save a full-window screenshot into
`Attachments/` and link it here.

- [ ] Navigation: sidebar or top bar, item order, grouping, icons
- [ ] Fleet list / home
- [ ] Fleet detail and fleet settings
- [ ] Station detail and station config
- [ ] Players, player detail
- [ ] Roles
- [ ] Bans and reports
- [ ] Events
- [ ] Match History
- [ ] Account
- [ ] Colours, fonts, spacing, corner radius, button and table styles → [[Theme Tokens]]

> [!warning] Blocked on the network this was set up on
> On 2026-11-11 both `dashboard.oriondrift.net` and `api.oriondrift.net` were blocked by a
> FortiGuard filter on the dev machine's network. Capture from a network where they load.

## Ground rule

Match the layout, structure and colours. Don't ship Another Axiom's logos or artwork in the
app without their permission.
