# Moderation

Built 2026-11-12 from the saved public dashboard bundle, read as text only with
`python3 -I tools/dashboard/read.py` and text inspection. Nodes 4, 26–28 and root node 0;
node 30 supplies the player ban-history response and query evidence.

## Official layout and classic routes

- `#/fleets/:id/moderation`: node 4's Moderation label, Bans (stadium) and Reports
  (account-alert) subtabs. Node 26: centered “On <name> Fleet:”, Reports count (1000+ at
  the cap), Bans count and active count. Uses `reports.list` with limit 1000 and
  `moderation.bans` with expired/revoked included.
- `…/moderation/bans`: Bans heading, explanatory text, username autocomplete from loaded
  bans, Only Active Bans switch, Ban Player and refresh. Fleet Bans table: Name, Reason,
  Timestamp, Expiration, Status; date sorting (timestamp descending initially), filtered
  and total counts. Rows open Ban Details. Official code renders all rows, no paginator.
- `…/moderation/reports`: player-name filter; last-1000 explanation and historical column
  correction note. Columns: Reported Player, Reported By, Reason, Comments, Created At,
  Last Updated (`--` when unchanged). `reports.list.items`; rows open Report Details.
- Ban player by username: name autocomplete (`player.search`, `username` query; official
  response `items` is an array of strings), reason, 30 Minutes / 1 Hour / 1 Day / 7 Days /
  30 Days / Permanent / Custom. `moderation.banByUsername` body: username, reason,
  duration in minutes, -1 permanent. Shared export remains
  `banDialog({ fleetId, username, onDone })` for the people group.
- Ban Details: `moderation.getBan`, ID, user/name, creator ID, reason, created, expiration,
  duration, revoked, fleet ID and comments. Modify exposes reason, minutes, comments and
  active-ban Unban. Updates use `moderation.updateBan`; unban uses `moderation.unban`.
- Ban History: Ban Id, Username, Reason, Expires, Status. History entries open details.
- Report Details: report ID, reported player and reporter links, reason, created, fleet ID,
  comments. Modify saves comments through `reports.update`; Delete uses `reports.delete`.

## Differences in classic

- All actions remain visible without guessing key permissions or reporter identity.
- Destructive changes use confirmation dialogs, including a second confirmation for ban
  edits. Errors remain visible; success redraws. Inputs, row buttons and filters have
  accessible names. API text is never inserted as HTML.
- Active-only excludes revoked bans as well as expired bans (the official filter only
  checks expiration). Missing expiration is displayed as Permanent.
- Native datalists replace the dashboard's popup autocomplete. Default theme gradient
  replaces inline fleet colors, consistent with the pack's CSP.
- Show Ban History is reachable from Ban Details; the official opens it from Modify User.
  History uses `moderation.bans` with both inclusion flags and filters by user ID.
- No shared file changes needed. Fixtures include `player.search` for this checkout;
  Claude should reconcile any duplicate fixture supplied by the people group.

## Registry gaps

`player.bans` lacks `include_expired` and `include_revoked`. Official node 30 GETs the
user bans route with both true and reads `data.items`. No registry edits made. History
uses the supported fleet-wide list instead, so old bans remain included. The dedicated
user-history request is left out until the registry supports its parameters.

## Checks / handoff

- `node --check` on all six JS modules; `git diff --check`; lines kept below 140 columns.
- Preview served on port 8774. Node/linkedom DOM harness ran the actual preview stub and
  registry: each page populated, empty and 404; bans name filter; hostile fixture text;
  all dialogs; ban edits, unban, report comments/delete; every duration including custom
  123 and permanent -1; username autocomplete; permission failures on report update and
  ban creation; stale-page guard. Preview write log contained no MISTAKE lines.
- Firefox attempted once, failed before startup: transient scope DBus InvalidArgs,
  “Process 4 is a kernel thread, refusing.” No screenshots or visual verification.
  Claude must check browser layout, native datalist behavior and real Tauri CSP.
- No live API requests or Rust changes. Response shapes derive from the public bundle
  and registry; bans/getBan/updateBan are registry-verified, reports and banByUsername
  remain unverified live. No new verification claims.
- Work log is here because this task's explicit file allowlist excludes `A2-View-Vault/Dev Log/`.
