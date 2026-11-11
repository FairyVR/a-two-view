# Feature Parity with fleetview

Every page fleetview has today. Tick one when A-Two-View can replace it.

## Overview
- [ ] Dashboard (fleet overview)

## Fleet Ops
- [ ] Fleet Explorer
- [ ] Station Manager
- [ ] Gamemode Manager
- [ ] Board Manager (texture preview + calibration)

## Community
- [ ] Player Manager
- [ ] Player Lookup
- [ ] Roles
- [ ] Moderation (bans, reports)

## Activity
- [ ] Server Events
- [ ] Match History (built from `gamemode_stopped` events)

## Config
- [ ] LE Config Library
- [ ] Community Catalog
- [ ] Config Editor

## Developer
- [ ] Endpoint Explorer
- [ ] Dev Mode (request log)
- [ ] Logs

## System
- [ ] API Keys (encrypted vault, key test, permission probing)
- [ ] Settings (themes, base URL)
- [ ] Danger Zone

## Other
- [ ] Discord rich presence
- [ ] Auto-update
- [ ] Windows / macOS / Linux release builds

## Already ported
- [x] Endpoint registry (34 endpoints) → `crates/core/endpoints.json`
- [x] URL building with encoded path params → `a2view_core::build_url`
