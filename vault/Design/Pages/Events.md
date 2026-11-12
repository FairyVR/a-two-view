# Events

Implemented 2026-11-11 on `codex/classic-events`. Source: saved public dashboard
nodes 0, 3, 22, 23, 25 and scheduling/duration chunk `Bu-zHgq8.js`, read as text.
No official code was executed and no live API requests were made.

## Official layout and data

- `#/fleets/:id/events` (node 22): centered **Fleet Events**, “Create and modify
  fleet events.”, **Create new Event**, View Past Events, refresh, table columns
  **Event Title / Description / Start Time / Duration / Recurring**. Description
  shows its first line; ongoing events show an ends-at success chip. Rows open
  the event. Number of events to load offers 20/50/100. `fleetEvents.list` returns
  `{ events: [...] }`.
- Create New Event (node 0): Event Information (name/description), Event Scheduling
  (minutes/start/recurring; Daily/Weekly/Monthly/Custom weekdays), Event Announcement
  (type/location), Event Settings (station specific/public/open for signup).
  Online fleet stations are sorted by name. Times are converted from local input
  to UTC, including cron minute/hour/date/weekday. `fleetEvents.create` receives
  fields as query params. Its body is **`{}`**: node 0's `Jl` initializes `l={}`
  and sends `body:l`; the dialog never mutates that object. Config is added later.
- Node 3: **EVENT** + title, **Home / Setup / Customization** subtabs. Event comes
  from `fleetEvents.get` as a flat event object. Customization is delegated to the
  other owner's default export with exactly
  `{ fleetId, fleet, eventId, event, base, rest, fresh }`; `base` is the event route
  and `rest` is the remaining path after customization.
- `#/fleets/:id/events/:eventId` (node 23): **Welcome to [title]**, information table
  **Title / Description / Start Time / Duration / Recurring / Active**, then signup
  state/count and Revoke Signup for the signed-in user. During an event, duration
  is minutes remaining. Signups close at start. `fleetEvents.signups` returns
  `{ signups: [{ user_id, signup_id }] }`. Node 0's **Signup Data** dialog sends
  a single JSON string to `fleetEvents.signup.add`; removal uses query `signup_id`
  on `fleetEvents.signup.remove`.
- `#/fleets/:id/events/:eventId/setup` (node 25): **Event Setup**, Save and Delete
  Event, four cards sharing the create fields. Update sends explicit fields in the
  body, including `fleet_id` and `event_id`. Delete asks “Are you sure?”.

## Announcement compatibility

Copied from nodes 0/25 (values, not display labels): competitive allows
`station_spine, none`; social and racing allow `driftball_annex, none`; parkour
allows `driftball_district, driftball_annex, scraprun_district, station_spine, none`;
capture_the_beacon allows `driftball_annex, scraprun_district, none`; general allows
`none`. Scraprun disables location. Driftplex's value is `driftball_annex`.
Default selections are represented as null/omitted query params, matching the
initial event in the official dialog; the official options inconsistently use
`None` versus the compatibility map's `none`. Classic warns on incompatible
explicit selections without blocking submission.

## Differences in classic

- **Registry gap:** `fleetEvents.list` only declares `fleetId`. Node 22's `u()`
  sends query `{ get_past_events: a(T), limit: a(S) }` to the registered list route.
  View Past Events and Number of events to load are omitted until those params
  are registered; silently dropped controls would be misleading.
- API keys do not expose the signed-in player identity. Signup asks for a User ID
  in addition to the official free-text field. As requested, classic displays
  returned signup user IDs with confirmed Revoke Signup actions. The official
  page displays a count and only the current user's revoke button. No usernames
  or signup-data response fields are assumed; the server decides authorization.
- All actions/tabs and returned events remain available regardless of unknown
  scopes. Failures show the server's message. Delete and revoke require confirmation.
- No official illustration or API-supplied colors/images. Active chips have
  accessible labels, rows have real links, and data is inserted as text.
- Recurrence uses plain English plus UTC; unusual cron expressions display as
  cron text. Existing schedules are preserved unless scheduling fields change.
  Custom weekdays explicitly use UTC. An existing offline/missing station is
  preserved on setup instead of silently clearing it.
- Native labeled form controls, semantic headings, responsive table overflow;
  no framework, extra dependency, new app command, or shared-file change.
- Event customization belongs to another agent and is only routed here.

## Checks and handoff

- `node --check` passed on events.js, event-form.js, event-detail.js, event-setup.js;
  `git diff --check` passed. Fixture IDs were checked for duplicates.
- Temporary local Node DOM harness (not shipped) exercised populated/empty/error
  list and signups, setup/get failure, create/signup/revoke/update/delete dialogs
  and payloads, registry parameter validation, weekly/monthly UTC cron, compatible
  location warning behavior, and stale response suppression. This is a DOM shim,
  **not browser verification**. Fixture descriptions contain hostile-looking text.
- Preview server ran on port 8775. Firefox Snap failed before navigation with a
  DBus transient-scope error. Direct installed binary failed with “Could not find
  profile folder” and an EPERM user-namespace diagnostic despite a checkout-local
  target profile directory. **No screenshots or browser state/dialog checks were
  completed. Claude must visually check all three pages and dialogs with data,
  empty responses and API errors during review.** Real Tauri CSP also not checked.
- Registry marks list/get verified; their field shapes here follow public-client
  evidence, not new live verification. Signup and write endpoints remain unverified.
- This note records the handoff in the only permitted vault file; the shared daily
  dev log and generated registry reference were not edited.
