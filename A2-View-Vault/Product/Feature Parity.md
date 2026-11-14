# Feature Parity with fleetview

Every page fleetview has today. Tick one when A-Two-View can replace it.

## Overview
- [x] Dashboard (fleet picker and fleet overview, in `classic`)

## Fleet Ops
- [ ] Fleet Explorer
- [x] Station Manager (stations table and station pages, in `classic`)
- [ ] Gamemode Manager
- [ ] Board Manager (texture preview + calibration)

## Community
- [x] Player Manager (players, player detail, in `classic`)
- [ ] Player Lookup
- [x] Roles (roles, players by role, role dialogs, in `classic`)
- [x] Moderation (bans, reports, in `classic`)

## Activity
- [x] Server Events (fleet and station, in `classic`)
- [x] Match History (built from `gamemode_stopped` events, in `classic`)

## Config
- [ ] LE Config Library
- [ ] Community Catalog
- [x] Config Editor (fleet, station and event customization, in `classic`)

## Developer
- [x] Endpoint Explorer (the `explorer` UI pack)
- [ ] Dev Mode (request log)
- [ ] Logs

## System
- [ ] API Keys: storage in the OS keyring is done; key test and permission probing are not
- [ ] Settings (themes, base URL)
- [ ] Danger Zone

## Other
- [ ] Discord rich presence
- [ ] Auto-update
- [ ] Windows / macOS / Linux release builds

## Already ported
- [x] Endpoint registry (34 endpoints from fleetview, 64 now) → `crates/core/endpoints.json`
- [x] URL building with encoded path params → `a2view_core::build_url`
- [x] Calling any registry endpoint with a stored key → `endpoint_call`

## New in A-Two-View (not in fleetview)
- [x] Swappable UI packs (`ui/README.md`)
- [x] Scheduled fleet events: list, create, edit, delete, signups (in `classic`)
- [x] Browser preview of any pack with fake data (`tools/preview/`)
- [x] Official dashboard in an in-app window (untested against the live site)
