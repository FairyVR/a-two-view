# Role presets (classic)

A preset tailors `classic` to one kind of user: which fleet tabs are offered, in what order,
and the page a fleet opens on. Picked from **Preset** in the app bar; stored as the
`classic.preset` preference. Code: `ui/classic/presets.js`. Built 2026-11-12, owner's pick of
Moderator and Event host for the first round.

| Preset | Tabs (in order) | Lands on |
| --- | --- | --- |
| Full dashboard (default) | the 8 official tabs | Fleet overview |
| Moderator | Mod desk, Moderation, Players, Server Events | Mod desk |
| Event host | Event desk, Events, Stations, Server Events | Event desk |
| Custom | your pick, order and names (dialog in classic, stored as the `classic.customPreset` preference) | your pick |

Rules:
- A preset only changes what is **offered**. Every URL works under every preset.
- Permission hiding is unchanged: a tab goes only after its read answered 401
  (`fleetRefused`). Desk tabs are always offered; each desk panel removes itself after its
  own 401.

## Desks

- **Mod desk** (`pages/mod-desk.js`): latest reports (newest 8, count for the last 24 h,
  click → report dialog), active bans (soonest to expire first, click → ban dialog, Ban Player
  button), Find a player (the Players search, results link to player detail).
- **Event desk** (`pages/event-desk.js`): coming up (next 10 events, "in 18 hours" or
  Ongoing, Create Event button), stations now (online and visible first, then by players).

Both reuse the existing pages' dialogs and helpers (`createEventDialog` in `events.js`,
`stationStatus` in `stations.js`, the moderation dialogs).

## Adding a preset

Add an entry to `PRESETS` in `presets.js`. A new desk page goes in `pages/` and in
`DESK_TABS` in `main.js`. Ideas not built yet: Station operator (stations, config, match
history, restart), Role manager (roles, role players, bulk roles).
