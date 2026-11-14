# People pages

Built 2026-11-12 on `codex/classic-people`. Source: saved public dashboard nodes 29–32 and
node 0, inspected as text using `python3 -I tools/dashboard/read.py templates/calls` and
text excerpts. No dashboard bundle was executed and no live Orion Drift requests were made.

## Official layout and data

- **Players**, `#/fleets/:id/players` (node 29): centered Players heading and explanatory
  text, Role Players link, submitted username search, Add Roles To Players, refresh,
  Name / Discord / Created / Currently Online table, Total, pagination and 16/32/64/128
  page sizes. `player.listByFleet` sends `include_roles: true`, `page_size`, `page` and
  nonempty `search_string`. Online means last login within two minutes.
- **Player detail**, `#/fleets/:id/players/:userId` (node 30): username, Player ID / Created /
  Last Seen; Roles table (name, description, permission badges), Change Roles; Ban Information,
  Add Ban, current ban status and Created By / Reason / Created / Expires / Status table.
  Reports Against and Reports By follow, with total and unique-user counts, user / Reason /
  Comments / Created At / Last Updated columns. Sources: `player.get`, `player.roles`,
  `player.bans`, `reports.againstUser`, `reports.byUser` (reports use `limit: 500`). Sections
  fail independently, preserving the profile and other readable sections.
- **Roles**, `#/fleets/:id/roles` (node 31): Manage Fleet Roles, Players and Role Players links,
  Create new Role, refresh, Role / Description / Permissions table. `roles.list` returns `roles`.
- **Role Players**, `#/fleets/:id/roles/players` (node 32): Users with Roles on this Fleet,
  explanatory text about players who have never joined, local name search, refresh, Name /
  Roles table. Fetch `roles.list`, then `roles.members` per role; merge `users` by user id.

## Dialogs

- Create / Modify Role: name, description, permission autocomplete and removable permissions,
  admin warning. Existing roles show members, `user.search` autocomplete and member removal.
  Create uses `roles.create` (returned `role_id`) then `roles.updatePermissions`; editing uses
  `roles.update` then `roles.updatePermissions`. Creation retains the new id if the second write
  fails, and refuses to repeat creation if no id was returned. Delete uses `roles.delete`.
  Destructive actions require confirmation; admin edits/deletion require typing `confirm`.
- Add Players to Role: role selector, Search for players (`player.search`) and Bulk Add modes;
  pasted names split at commas/newlines, with a result per name. Uses `roles.assign` and checks
  both `success` and `user_exists`, including HTTP 200 with `user_exists: false`.
- Choose Roles for Player: `roles.list` and `player.roles`, role name/description/permission
  table, checkboxes, Changes, Apply Changes. Only differences are written. Removals require
  confirmation; changes involving admin require typing `confirm`. Partial failures retain
  successful changes so retry only writes the remainder.
- Modify User: profile fields, banned state, role selection, Ban/Unban, Show Ban History.
  Ban delegates to `banDialog({ fleetId, username, onDone })`; Unban confirms before calling
  `moderation.unban`. No ban implementation was copied into the people group.
- Assignments prefer `roles.assign` with username and integer `expires_hours: 0`, following
  the live registry notes. `roles.assignById` is the fallback when only an id is available.

## Differences in classic

- Permissions never hide actions; server errors are displayed. Real links, buttons, labels,
  checkboxes and table headers replace mouse-only interactive rows.
- A Modify User button on player detail makes the requested node-0 dialog reachable alongside
  Change Roles. Its role controls share the choose-roles implementation. Show Ban History
  navigates to the player's existing ban section rather than duplicating a history modal.
- Ban/report rows are read-only here. Their moderation editing dialogs are outside this group's
  ownership and have no shared interface supplied to this task. Add Ban uses the shared stub,
  which the moderation group replaces at merge. Kick is omitted: there is no captured endpoint.
- Opening Add Players does not automatically create a Player role or grant permissions as node 0
  does. Roles are explicitly created through Create new Role. No expiry of 72 hours is requested:
  the registry recommends 0 and documents unreliable expiry enforcement.
- Autocomplete shows up to five results locally. Search results are buttons; selecting one adds
  that name. Bulk input is deduplicated and requests run sequentially, with accurate completion.
- Admin confirmations also cover adding admin and admin-role grants, beyond the official
  removal confirmations. No API permissions are inferred from these warnings.
- Permanent bans explicitly say Permanent / Permanently Banned. API text, including the hostile
  fixture username `<b>Mallory</b>`, is inserted only as text. No new icons or shared-file changes.

## Registry gaps

Do not change the registry from this branch; integrating agent can reconcile these:

1. `player.bans` lacks `include_expired` and `include_revoked` query parameters. Node 30 passes
   both as true. Classic calls the registered endpoint without them, so historical rows are
   shown only if returned by the server; complete history cannot be requested yet.
2. Resolved before the role-page branch: `player.search` now registers `limit`. Classic sends
   `{ username, limit: 5 }`, matching node 0.
3. **No gap for `player.listByFleet`:** all node-29 parameters already exist in this checkout.

## Validation and handoff

- `node --check` passed for all seven changed/added JS files; `git diff --check` passed.
  Lines stay below 140 columns; fixture ids are unique across this checkout's fixture files.
- Preview server on **8773** serves the pack, injected command stub and people fixtures.
- Temporary Node/linkedom DOM checks passed for all four pages with data, empty responses and
  missing-fixture 404s; search parameters; all dialog read errors; create/edit/delete role writes;
  typed admin permission removal and deletion; role-member autocomplete/add/remove; single and
  bulk grants; HTTP-200 unknown usernames; choose-role grants/removals; Modify User; shared Ban
  integration; Unban confirmation; partial role/create retries; missing created id; independent
  detail failures; stale page, autocomplete and closed-dialog responses. Every tested endpoint
  parameter was checked against the registry. Harness: `/tmp/people-check/check.mjs` (not shipped).
- **Not checked:** Firefox exited 46 before starting: `cannot create transient scope`, DBus
  `InvalidArgs`, `Process 4 is a kernel thread, refusing`. No screenshots or visual inspection
  were possible. Claude must visually check all routes and dialogs during review. Real Tauri
  CSP behavior and live API writes were not tested. Rust is unchanged.
- Response wrappers are based on the public code and registry examples. No new live verification
  is claimed. `roles.create/update/updatePermissions/delete/assignById`, `player.roles`,
  `user.search`, and the report reads remain marked unverified in the registry.
- `people.json` owns player/role/user fixtures and includes the two report reads for standalone
  detail preview; reconcile any report fixture duplicates with moderation at merge.
- Work was confined to the assigned files. This dated handoff serves as this group's dev note;
  the shared Dev Log was not edited because it is outside the explicit file ownership list.


## Role page and bulk add — 2026-11-12

Owner-requested extension on `codex/role-page`: clicking a role now opens
`#/fleets/:id/roles/:roleId`. `roles/players` still opens the existing cross-role players page.
The official reference remains node 31 and the node-0 role editor, read as text only; the
page layout and richer bulk workflow intentionally extend that editor at the owner's request.

- Role details come from `roles.list`; an absent id shows "Role not found". Name and description
  save with `roles.update`, only when changed. Create remains a dialog and navigates to the
  returned role id after permissions save. Partial-create retry still retains the created id.
- All 56 node-0 `Ri` scopes are shared with the create dialog, in official order. The role page
  groups switches by subject and shows the literal scopes. Every change writes the full list
  through `roles.updatePermissions`, with one permission write at a time, brief Saved status,
  rollback on error, and typed `confirm` for either admin transition. Unknown scopes remain
  visible under Other; custom scopes can be added. No permission meanings are invented.
- Members use `roles.members`, linked player names, confirmed `roles.unassign`, and
  `player.search` with username and limit 5 for single adds. Delete uses `roles.delete`, with
  typed confirmation for admin roles, then returns to the roles list.
- `role-bulk.js` is shared by the page and Add Players to Role dialog. The pure exported parser
  in `role-bulk-parse.js` trims and case-insensitively deduplicates newline/comma/semicolon/tab
  input. Removable preview chips mark existing members as skipped. Sequential `roles.assign`
  calls send username, role_id and integer expires_hours 0, show progress, and can be stopped
  after the current request. Added / Not found / Failed groups preserve server errors;
  Retry failed only retries failures, and Copy includes unresolved and unattempted names.
  Completion or stopping refreshes members. Closing/navigating prevents further queue writes.
- Fixture Admin has Nova, Rook and the literal hostile-looking name; Moderator has Rook and
  an `example:custom` permission to demonstrate Other. Fixtures are static: writes are logged
  but do not mutate reads, so a newly created fixture id may show Role not found after navigation.

Validation: `sh tools/check-js.sh`, `git diff --check`, and a one-off Node module assertion of
all parser separators, trimming, case-insensitive deduplication and empty input passed.
Temporary Linkedom checks (`/tmp/people-check/role-page.mjs`, not shipped) covered links,
data/empty/missing/read-error states, safe text, dirty save payloads, full permission writes,
unknown/custom scope preservation, rollback, admin on/off confirmation, serialized writes,
stale responses, search params, member add/remove/refresh, deletion, create navigation, bulk
skip/results/server failures/retry/copy/stop, and dialog closure stopping the queue. All tested
endpoint parameters were validated against the registry. Preview on port 8789 serves the new
module and fixtures. No new registry gaps or shared-file changes were required.

Not checked: Firefox failed before launch with exit 46 (`cannot create transient scope`, DBus
InvalidArgs, `Process 4 is a kernel thread, refusing`). No screenshots/visual review, real Tauri
CSP test, or live API writes were possible. Claude should visually check both role pages and
the Add Players dialog. Existing registry verification statuses remain unchanged. Clipboard
uses the browser API; failures are displayed, but native clipboard access was not tested.
This dated handoff is the dev note because the explicit ownership list excludes the shared Dev Log.

## Roles polish — 2026-11-12

Owner-requested changes on `codex/roles-polish`, extending the official node-31 roles list:

- Search roles beside refresh filters locally as you type by name, description or permission,
  case-insensitively. Clearing search restores all roles; unmatched searches show "No roles match".
- Clicking a role row opens its detail route. The name remains a real link for keyboard and
  middle-click navigation; clicks on links/buttons and their descendants bypass the row handler.
- `global:level_editor` and `level_editor` join the shared permission list, under Level Editor
  on the detail page and in create/modify autocomplete. These are owner-requested additions,
  not scopes found in the official editor. No permission hints or live verification were added.

Validation: `sh tools/check-js.sh` and `git diff --check` passed. Temporary Linkedom checks
covered name/description/permission search, mixed case, clearing/no matches, row navigation,
link/button descendants, empty/read-error states, Level Editor grouping, permission write
payloads preserving existing scopes, and both dialog lists. Preview on port 8793 serves the
updated module. No shared files or registry changes were needed.

Not checked: Firefox exited 46 before launch (`cannot create transient scope`, DBus InvalidArgs,
`Process 3 is a kernel thread, refusing`). Claude must check the visual layout and native
keyboard/middle-click behavior. Real Tauri CSP and live API writes were not checked.
This dated handoff is the dev note; the shared Dev Log is outside the assigned files.
