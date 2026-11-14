// Mod Bench's pure pieces: no DOM and no API, so the tests can run them directly.

// Ban reason templates, per fleet, in this app's web storage. All packs share one origin, so
// classic's ban dialog reads the same key (ui/classic/pages/ban-dialog.js).
export const templateKey = (fleetId) => `a2view.banTemplates.${fleetId}`;
export const validDuration = (minutes) => Number.isInteger(minutes) && (minutes > 0 || minutes === -1);
export function readTemplates(storage, fleetId) {
  try {
    const saved = JSON.parse(storage.getItem(templateKey(fleetId)) ?? '[]');
    return (Array.isArray(saved) ? saved : []).filter((t) => t && typeof t.name === 'string' && t.name.trim()
      && typeof t.reason === 'string' && validDuration(t.duration));
  } catch { return []; }
}
// Returns false when storage is unavailable, so the caller can say the templates were not kept.
export function writeTemplates(storage, fleetId, templates) {
  try {
    if (templates.length) storage.setItem(templateKey(fleetId), JSON.stringify(templates));
    else storage.removeItem(templateKey(fleetId));
    return true;
  } catch { return false; }
}

// Suggested length from the player's earlier bans in this fleet: first ban 24 hours, second
// 7 days, third and later permanent. A revoked ban was lifted, so it does not count.
export function suggestDuration(pastBans) {
  const earlier = pastBans.filter((ban) => !ban.revoked).length;
  return { earlier, minutes: earlier === 0 ? 1440 : earlier === 1 ? 10080 : -1 };
}

// The open report queue grouped by accused player, most reports first.
export function groupReports(reports) {
  const groups = new Map();
  for (const report of reports) {
    const key = report.reported_player_id ?? report.reported_username ?? '?';
    if (!groups.has(key)) groups.set(key, { key, userId: report.reported_player_id, username: report.reported_username, reports: [] });
    const group = groups.get(key);
    group.username ??= report.reported_username;
    group.reports.push(report);
  }
  return [...groups.values()].sort((a, b) => b.reports.length - a.reports.length
    || String(a.username ?? a.key).localeCompare(String(b.username ?? b.key)));
}

// Active bans for the review queue, soonest to end first, permanent ones last.
export function reviewBans(bans, { now = Date.now(), parse, permanent = false, noReason = false }) {
  const end = (ban) => (ban.expiration ? parse(ban.expiration) : Infinity);
  return bans.filter((ban) => !ban.revoked && end(ban) > now)
    .filter((ban) => (!permanent || !ban.expiration) && (!noReason || !String(ban.reason ?? '').trim()))
    .sort((a, b) => end(a) - end(b));
}

// The new `duration` (minutes from the ban's start) after moving its end by `minutes`, or
// `skip` with why not. `full` is the moderation.getBan answer.
export function shiftedDuration(full, minutes, parse) {
  const start = parse(full.timestamp);
  const derived = full.expiration && Number.isFinite(start) ? Math.round((parse(full.expiration) - start) / 60000) : null;
  const base = Number.isFinite(full.duration) ? full.duration : derived;
  if (base == null || base < 0 || !full.expiration) return { skip: 'Permanent, left as it is.' };
  const duration = base + minutes;
  // A duration below 1 would make the ban permanent (negative means permanent), so never send one.
  if (duration < 1) return { skip: 'Would end before it started. Lift it instead.' };
  return { duration };
}

// Runs `work` on each item in turn (not all at once, to go easy on the API) and reports each
// outcome: ok, refused (401 Invalid Permissions), error, or skipped (work returned { skip }).
export function outcome(result, err) {
  if (err) return err.refused ? { kind: 'refused', text: 'Refused: this key may not do this here.' } : { kind: 'error', text: String(err?.message ?? err) };
  if (result && typeof result === 'object' && 'skip' in result) return { kind: 'skipped', text: result.skip };
  return { kind: 'ok', text: 'Done' };
}
export async function runEach(items, work, onEach = () => {}) {
  const results = [];
  for (const item of items) {
    let result;
    try { result = outcome(await work(item)); } catch (err) { result = outcome(null, err); }
    results.push(result);
    onEach(item, result);
  }
  return results;
}
export function tally(results) {
  const counts = { ok: 0, refused: 0, error: 0, skipped: 0 };
  for (const { kind } of results) counts[kind] += 1;
  const words = [[counts.ok, 'done'], [counts.refused, 'refused'], [counts.error, 'failed'], [counts.skipped, 'skipped']];
  return { ...counts, text: words.filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(', ') || 'Nothing to do' };
}
