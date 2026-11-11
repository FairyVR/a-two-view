> [!warning] Generated from `crates/core/endpoints.json`. Do not edit by hand.

34 endpoints. Background and gotchas: [[API Discovery]].

## config

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `fleet.config.get` | GET | `/v1/fleets/:fleetId/config` | `fleet_config:read` | verified |
| `fleet.config.set` | POST | `/v1/fleets/:fleetId/config` | `fleet_config:write` | verified |
| `station.config.get` | GET | `/v2/stations/:stationId/config` | `station_config:read` | verified |
| `station.config.set` | POST | `/v2/stations/:stationId/config` | `station_config:write` | verified |
| `station.config.delete` | DELETE | `/v2/stations/:stationId/config` | `station_config:write` | verified |

## events

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `fleetEvents.list` | GET | `/v2/fleets/:fleetId/events` | `server_event:read` | verified |
| `fleetEvents.get` | GET | `/v2/events/:eventId` | `server_event:read` | verified |

## fleet

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `fleet.list` | GET | `/v2/fleets` | `fleet:read` | verified |
| `fleet.get` | GET | `/v1/fleets/:fleetId` | `fleet:read` | verified |
| `fleet.update` | PATCH | `/v1/fleets/:fleetId` | `fleet:write` | **unverified** |

## moderation

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `player.bans` | GET | `/v1/fleets/:fleetId/users/:userId/bans` | `user_data:read` | verified |
| `moderation.bans` | GET | `/v2/fleets/:fleetId/bans` | `user_data:read` | verified |
| `moderation.ban` | POST | `/v2/fleets/:fleetId/users/:userId/ban` | `user_ban:write` | verified |
| `moderation.unban` | PATCH | `/v2/fleets/:fleetId/users/:userId/unban` | `user_ban:revoke` | verified |
| `moderation.getBan` | GET | `/v1/fleets/:fleetId/bans/:banId` | `user_data:read` | verified |
| `moderation.updateBan` | PATCH | `/v1/fleets/:fleetId/bans/:banId` | `user_ban:update` | verified |
| `reports.list` | GET | `/v2/fleets/:fleetId/reports` | `fleet_report:read` | verified |

## player

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `user.get` | GET | `/v2/users/:userId` | `user_data:read` | verified |
| `player.search` | GET | `/v1/user_search` | `user_data:read` | verified |
| `player.listByFleet` | GET | `/v3/fleets/:fleetId/users` | `user_data:read` | verified |
| `player.get` | GET | `/v1/fleets/:fleetId/users/:userId` | `user_data:read` | verified |

## roles

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `roles.list` | GET | `/v1/fleets/:fleetId/roles` | `role:read` | verified |
| `roles.members` | GET | `/v2/fleets/:fleetId/roles/:roleId/users` | `role:read` | verified |
| `roles.create` | POST | `/v1/fleets/:fleetId/roles` | `role:write` | **unverified** |
| `roles.updatePermissions` | PATCH | `/v1/fleets/:fleetId/roles/:roleId/permissions` | `role:write` | **unverified** |
| `roles.delete` | DELETE | `/v1/fleets/:fleetId/roles/:roleId` | `role:write` | **unverified** |
| `roles.assign` | POST | `/v2/fleets/:fleetId/user_roles` | `user_roles:write` | verified |
| `roles.unassign` | DELETE | `/v1/fleets/:fleetId/users/:userId/role/:roleId` | `role:write` | verified |

## server-events

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `events.fleet` | GET | `/v2/fleets/:fleetId/server_events` | `server_event:read` | verified |
| `events.station` | GET | `/v2/stations/:stationId/server_events` | `server_event:read` | verified |

## station

| id | method | path | scope | status |
| --- | --- | --- | --- | --- |
| `fleet.stations` | GET | `/v2/fleets/:fleetId/stations` | `station:read` | verified |
| `station.list` | GET | `/v2/stations` | `station:read` | verified |
| `station.get` | GET | `/v2/stations/:stationId` | `station:read` | verified |
| `station.update` | PATCH | `/v1/stations/:stationId` | `station:write` | verified |

## Notes

- **`fleet.get`**: Live-verified 2026-07-22 against the official dashboard (200, session auth): the response is FLAT at the root — no `fleet` wrapper. Stations here include ip/disabled/last_event, which the v2 lists omit. (/v2/fleets/{id} still 404s.)
- **`fleet.update`**: Root fleet resource 404s on v2; v1 PATCH unconfirmed against the live API. The capability is real — the official dashboard has a "Change Fleet Name" admin setting (seen 2026-07-22) — but its exact route/body was not captured.
- **`station.config.set`**: Body is a FLAT dotted-key map — no `config` wrapper — with ALL values as strings, and only the changed keys (partial update). Wrapped/typed/full-blob bodies 422. Verified from the working StrikeTournamentTool bot.
- **`station.config.delete`**: Body is REQUIRED: a JSON array of dotted config key names to delete (schema live-verified 2026-07-23 via 422 probing; no body → 422). There is no bodiless "reset all" — reset = DELETE with every override key.
- **`roles.list`**: Live-verified 2026-07-18 against /v1 (v2/v3 404). Response wrapped in `roles`.
- **`roles.members`**: Live-confirmed 2026-07-20: the reliable way to list a role’s members — the v3 user list returns roles:null. Response is the fleet users holding this role.
- **`roles.create`**: Roles resource 404s on v2; v1 path unconfirmed against the live API.
- **`roles.updatePermissions`**: Roles resource 404s on v2; v1 path unconfirmed against the live API.
- **`roles.delete`**: Roles resource 404s on v2; v1 path unconfirmed against the live API.
- **`roles.assign`**: Live-verified 2026-07-23: POST /v2/fleets/:fleetId/user_roles takes a USERNAME (no id resolution needed) and, unlike the old v1 users/:userId/roles/:roleId route, does NOT require the user to have played in the fleet. Use this by default. Body REQUIRES expires_hours as an INTEGER (omitting it or null both 422). Expiry enforcement looks absent (a 1h grant never auto-removed); we send 0 for no expiry. Responds { success, user_exists } — user_exists:false means no such username (still HTTP 200).
- **`roles.unassign`**: Live-verified 2026-07-20: DELETE returns 200 {"success":true}. Note the singular `/role/` segment (assign uses plural `/roles/`).
- **`user.get`**: Requires the global user_data:read scope (fleet-level user_data:read is not enough); the 401 body names the missing scope.
- **`player.listByFleet`**: Live-verified 2026-07-18: 200 with usernames + last_login. (/v2/fleets/{id}/users also exists but returns a smaller member subset.)
- **`moderation.getBan`**: Live-verified 2026-07-24. Unlike the fleet bans list, this returns `comments` and `duration` (minutes). Note `expiration` is UTC but omits the trailing Z.
- **`moderation.updateBan`**: Live-verified 2026-07-24 (edit succeeded from FleetView). Body requires all three of reason + duration + comments (each was reported required by a 422). `reason` and `comments` are distinct fields; `duration` is echoed back verbatim to preserve the ban length.
- **`events.station`**: `event_data` is a JSON string — parse it client-side.
