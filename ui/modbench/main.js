// Mod Bench: work a fleet's report queue and bans. Every write is the same request classic
// makes (which mirrors the official dashboard), and the server decides what this key may do.
import { $, act, ago, api, card, confirmBox, credentialId, failure, field, fillFleets, h, list, loadKeys, loading, manageKeys, message, openableFleets, openSettings, parseTime, prefs, toast, useKey, watchKeys }
  from './core.js';
import { groupReports, readTemplates, reviewBans, runEach, shiftedDuration, suggestDuration, tally, validDuration, writeTemplates } from './logic.js';

const DURATIONS = [[30, '30 min'], [60, '1 hour'], [1440, '1 day'], [10080, '7 days'], [43200, '30 days'], [-1, 'Permanent']];
const durationLabel = (minutes) => DURATIONS.find(([value]) => value === minutes)?.[1] ?? `${minutes} minutes`;
const REPORT_LIMIT = 1000; // the queue read's cap: reports past it are never loaded
// The storage object itself can throw (blocked site data), so templates go through this.
const store = () => { try { return localStorage; } catch { return null; } };
const active = (ban) => !ban.revoked && (!ban.expiration || parseTime(ban.expiration) > Date.now());
// `errors` holds a failed queue read per mode, shown in the queue instead of an empty list.
const state = { fleetId: null, mode: 'reports', reports: [], bans: [], errors: {}, selected: null, ticket: 0, call: null, load: 0 };

// A case calls the API only for the fleet and key it was drawn for, and only while it is the
// case on screen: once the case, fleet or key changes, its calls are refused, not sent.
function caseApi() {
  const fleetId = state.fleetId;
  const key = credentialId;
  const mine = ++state.ticket;
  // `call.to` sends to another fleet with the same key (banning in several fleets at once).
  const to = (target, endpointId, params = {}, body) => (call.current()
    ? api(endpointId, { ...params, fleetId: target }, body, key)
    : Promise.reject(new Error('This case is out of date (the fleet or key changed), so nothing was sent.')));
  const call = (endpointId, params, body) => to(fleetId, endpointId, params, body);
  Object.assign(call, { to, fleetId, current: () => mine === state.ticket });
  state.call = call;
  return call;
}
// Drops the queue and case at once, so nothing left on screen can act on the old fleet or key.
function clearCase() {
  Object.assign(state, { selected: null, call: null, reports: [], bans: [], errors: {} });
  state.ticket += 1;
  state.load += 1; // a queue still loading for the old fleet or key is dropped
  $('queue').replaceChildren();
  $('case').replaceChildren(h('p', { class: 'empty', text: 'Nothing selected.' }));
}

const details = (pairs) => h('dl', {}, pairs.filter(([, v]) => v != null && v !== '').flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })]));
const banState = (ban) => (ban.revoked ? ['', 'Revoked'] : active(ban) ? ['active', 'Active'] : ['', 'Expired']);
const expiry = (ban) => (ban.expiration ? `${active(ban) ? 'ends' : 'ended'} ${ago(ban.expiration)}` : 'permanent');
// One line of a bulk run: what it was for and how it went.
const KINDS = { ok: ['ok', 'OK'], refused: ['active', 'Refused'], error: ['active', 'Failed'], skipped: ['', 'Skipped'] };
const resultLine = (label, result) => h('span', { class: 'result' }, h('span', { class: `pill ${KINDS[result.kind][0]}`, text: KINDS[result.kind][1] }),
  label && h('span', { text: label }), result.kind !== 'ok' && h('small', { class: 'muted', text: result.text }));
const tallyToast = (what, results) => { const t = tally(results); toast(`${what}: ${t.text}.`, t.refused || t.error ? 'bad' : 'ok'); };

// ── Queue ────────────────────────────────────────────────────────────────────────────────
const idOf = (item) => item.report_id ?? item.ban_id;
function shownItems() {
  const q = $('filter').value.trim().toLowerCase();
  const items = state.mode === 'reports' ? state.reports : state.bans.filter((ban) => $('all-bans').checked || active(ban));
  return items.filter((item) => !q || [item.reported_username, item.reporting_username, item.username, item.reason]
    .some((text) => String(text ?? '').toLowerCase().includes(q)));
}
function drawQueue() {
  const items = shownItems();
  $('count-reports').textContent = state.errors.reports ? '!' : String(state.reports.length);
  $('count-bans').textContent = state.errors.bans ? '!' : String(state.bans.filter(active).length);
  if (state.errors[state.mode]) return $('queue').replaceChildren(h('li', {}, failure(state.errors[state.mode])));
  $('queue').replaceChildren(...(items.length ? items.map((item) => h('li', {}, h('button', {
    type: 'button', 'aria-current': String(idOf(item) === idOf(state.selected ?? {})), onclick: () => select(item),
  }, state.mode === 'reports'
    ? [h('strong', { text: item.reported_username ?? item.reported_player_id ?? 'Unknown player' }),
      h('small', { text: `${item.reason ?? 'No reason'} · ${ago(item.created)}` })]
    : [h('strong', { text: item.username ?? item.user_id ?? 'Unknown player' }),
      h('small', { text: `${banState(item)[1]} · ${expiry(item)} · ${item.reason ?? ''}` })])))
    : [h('li', { class: 'muted', text: state.mode === 'reports' ? 'No reports. Nice.' : 'No bans to show.' })]));
}
function setMode(mode) {
  state.mode = mode;
  $('mode-reports').setAttribute('aria-pressed', String(mode === 'reports'));
  $('mode-bans').setAttribute('aria-pressed', String(mode === 'bans'));
  $('all-bans-label').hidden = mode !== 'bans';
  state.selected = null;
  drawQueue();
  const first = shownItems()[0];
  if (first) select(first);
  else {
    state.ticket += 1; // the case leaving the screen can no longer call the API
    state.call = null;
    $('case').replaceChildren(h('p', { class: 'empty', text: 'Nothing selected.' }));
  }
}
function move(step) {
  const items = shownItems();
  const at = items.findIndex((item) => idOf(item) === idOf(state.selected ?? {}));
  const next = items[Math.min(items.length - 1, Math.max(0, at + step))];
  if (next) select(next);
}

async function loadQueue() {
  const fleetId = state.fleetId;
  const mine = ++state.load;
  $('queue').replaceChildren(h('li', {}, loading('Loading')));
  const [reports, bans] = await Promise.all([
    api('reports.list', { fleetId, limit: REPORT_LIMIT }).catch((err) => err),
    api('moderation.bans', { fleetId, include_revoked: true, include_expired: true }).catch((err) => err),
  ]);
  if (mine !== state.load) return;
  state.reports = reports instanceof Error ? [] : list(reports?.items).sort((a, b) => (parseTime(b.created) || 0) - (parseTime(a.created) || 0));
  state.bans = bans instanceof Error ? [] : list(bans?.bans).sort((a, b) => (parseTime(b.timestamp) || 0) - (parseTime(a.timestamp) || 0));
  state.errors = { reports: reports instanceof Error ? reports : null, bans: bans instanceof Error ? bans : null };
  setMode(state.mode);
}

// ── Pieces of a case ────────────────────────────────────────────────────────────────────
// The ban form: a reason template, reason, a duration, and the ban, optionally in other fleets
// too. `username` may be an input for a new ban. `note` adds a line to the confirmation.
// The returned node has `suggest(bans)`, given the player.bans answer (or the Error it threw).
function banForm({ username, reason = '', onBanned, call, submitText = 'Ban', note = '' }) {
  const reasonBox = h('textarea', { 'aria-label': 'Reason for the ban', placeholder: 'Reason (the player may see this)' });
  reasonBox.value = reason;
  let minutes = 1440;
  let touched = false; // a duration the moderator chose is never replaced by the suggestion
  const custom = h('input', { type: 'number', min: 1, step: 1, placeholder: 'minutes', 'aria-label': 'Custom duration in minutes', hidden: true });
  custom.addEventListener('input', () => { touched = true; });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Duration' });
  const pick = (value, byHand = true) => {
    minutes = value;
    touched ||= byHand;
    custom.hidden = value !== 'custom';
    for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip.dataset.value === String(value)));
  };
  const setDuration = (value, byHand = true) => {
    if (DURATIONS.some(([preset]) => preset === value)) return pick(value, byHand);
    pick('custom', byHand);
    custom.value = String(value);
  };
  chips.append(...[...DURATIONS, ['custom', 'Custom']].map(([value, label]) =>
    h('button', { type: 'button', 'data-value': value, text: label, onclick: () => pick(value) })));
  pick(1440, false);
  const hint = h('p', { class: 'muted hint' });

  // Templates: saved per fleet on this computer, edited in a dialog.
  const templatePick = h('select', { 'aria-label': 'Reason template' });
  let templates = [];
  const fillTemplates = () => {
    templates = readTemplates(store(), call.fleetId);
    templatePick.replaceChildren(h('option', { value: '', text: templates.length ? 'Use a template…' : 'No templates yet' }),
      ...templates.map((t, i) => h('option', { value: String(i), text: `${t.name} (${durationLabel(t.duration)})` })));
  };
  templatePick.addEventListener('change', () => {
    const t = templates[templatePick.value];
    if (!t) return;
    reasonBox.value = t.reason;
    setDuration(t.duration);
  });
  fillTemplates();
  const editTemplates = h('button', { type: 'button', class: 'ghost', text: 'Edit templates', onclick: () => templateEditor(call.fleetId).then(fillTemplates) });

  // Also ban in other fleets this key can open: each request goes to its own fleet, same key.
  let picks = [];
  const others = h('div', { class: 'fleet-picks', hidden: true });
  const also = h('input', { type: 'checkbox' });
  also.addEventListener('change', async () => {
    others.hidden = !also.checked;
    if (!also.checked || picks.length || others.dataset.loading) return;
    others.dataset.loading = '1';
    others.replaceChildren(loading('Loading fleets'));
    try {
      const fleets = (await openableFleets(10 * 60_000)).filter((fleet) => fleet.fleet_id !== call.fleetId);
      if (!call.current()) return;
      picks = fleets.map((fleet) => ({ fleet, box: h('input', { type: 'checkbox' }) }));
      others.replaceChildren(...(picks.length ? picks.map(({ fleet, box }) => h('label', { class: 'check' }, box, fleet.fleet_name ?? fleet.fleet_id))
        : [h('p', { class: 'muted', text: 'This key cannot open any other fleet.' })]));
    } catch (err) { others.replaceChildren(failure(err)); } finally { delete others.dataset.loading; }
  });
  const results = h('ul', { class: 'results' });
  // The player this form has already banned in its own fleet: a retry for the other fleets (or
  // a second click while reports are being dismissed) must not ban them here again.
  let bannedHere = null;

  const submit = h('button', { type: 'button', class: 'danger', text: submitText });
  submit.addEventListener('click', async () => {
    const name = (typeof username === 'string' ? username : username.value).trim();
    const duration = minutes === 'custom' ? Number(custom.value) : minutes;
    if (!name) return toast('Enter the player to ban.', 'bad');
    if (!reasonBox.value.trim()) return toast('Enter a reason.', 'bad');
    if (!validDuration(duration)) return toast('Enter a whole number of minutes.', 'bad');
    const label = durationLabel(duration);
    const body = { username: name, reason: reasonBox.value, duration };
    const targets = also.checked ? picks.filter(({ box }) => box.checked).map(({ fleet }) => fleet) : [];
    const summary = `${label}. Reason: ${reasonBox.value.trim()}${note ? ` ${note}` : ''}`;
    const here = bannedHere !== name;
    if (!targets.length) {
      if (!here) return toast(`${name} is already banned in this fleet from this form. Tick other fleets to ban there.`, 'bad');
      if (!(await confirmBox(`Ban ${name}?`, summary, 'Ban'))) return;
      const ok = await act(submit, () => call('moderation.banByUsername', {}, body), `${name} banned (${label}).`);
      if (ok && call.current()) { bannedHere = name; onBanned?.(); }
      return;
    }
    const fleets = [...(here ? [{ fleet_id: call.fleetId, fleet_name: 'This fleet' }] : []), ...targets];
    const names = targets.map((fleet) => fleet.fleet_name ?? fleet.fleet_id).join(', ');
    const plural = fleets.length === 1 ? 'fleet' : 'fleets';
    if (!(await confirmBox(`Ban ${name} in ${fleets.length} ${plural}?`, `${here ? 'This fleet and ' : ''}${names}. ${summary}`, 'Ban'))) return;
    submit.disabled = true;
    results.replaceChildren();
    const outcomes = await runEach(fleets, (fleet) => call.to(fleet.fleet_id, 'moderation.banByUsername', {}, body),
      (fleet, result) => results.append(h('li', {}, resultLine(fleet.fleet_name ?? fleet.fleet_id, result))));
    submit.disabled = false;
    tallyToast(`Ban ${name}`, outcomes);
    // Untick the fleets that worked, so a retry goes only to the ones that did not.
    fleets.forEach((fleet, i) => { if (outcomes[i].kind === 'ok') { for (const p of picks) if (p.fleet === fleet) p.box.checked = false; } });
    // `many`: the per-fleet results are on screen, so a caller should not redraw this form.
    if (here && outcomes[0].kind === 'ok' && call.current()) { bannedHere = name; onBanned?.({ many: true }); }
  });
  const node = h('div', { class: 'ban-form' },
    h('div', { class: 'row' }, templatePick, editTemplates), field('Reason', reasonBox), field('Duration', chips), custom, hint,
    h('label', { class: 'check' }, also, 'Also ban in other fleets this key can open'), others,
    h('div', { class: 'row' }, submit), results);
  node.suggest = (bans) => {
    if (bans instanceof Error) {
      hint.textContent = 'Ban history could not be read, so no length is suggested.';
      return;
    }
    const { earlier, minutes: suggested } = suggestDuration(list(bans?.items));
    hint.textContent = `Suggested: ${durationLabel(suggested)} (${earlier ? `${earlier} earlier ban${earlier > 1 ? 's' : ''} in this fleet` : 'first ban in this fleet'}).`;
    if (!touched) setDuration(suggested, false);
  };
  return node;
}

// The ban reason templates for one fleet, kept in this app's web storage. Resolves when closed.
function templateEditor(fleetId) {
  return new Promise((resolve) => {
    const rows = h('div', { class: 'templates' });
    const addRow = (t = { name: '', reason: '', duration: 1440 }) => {
      const name = h('input', { type: 'text', placeholder: 'Name', 'aria-label': 'Template name' });
      name.value = t.name;
      const duration = h('input', { type: 'number', step: 1, 'aria-label': 'Suggested duration in minutes, -1 for permanent', title: 'Minutes; -1 = permanent' });
      duration.value = String(t.duration);
      const reason = h('textarea', { placeholder: 'Reason text', 'aria-label': 'Template reason' });
      reason.value = t.reason;
      const row = h('div', { class: 'template' }, name, duration, h('button', { type: 'button', text: 'Remove', onclick: () => row.remove() }), reason);
      row.read = () => ({ name: name.value.trim(), reason: reason.value, duration: Number(duration.value) });
      rows.append(row);
    };
    readTemplates(store(), fleetId).forEach((t) => addRow(t));
    const dialog = h('dialog', { class: 'confirm wide' });
    const save = () => {
      const kept = [...rows.children].map((row) => row.read()).filter((t) => t.name || t.reason.trim());
      if (kept.some((t) => !t.name || !t.reason.trim())) return toast('Each template needs a name and a reason.', 'bad');
      if (kept.some((t) => !validDuration(t.duration))) return toast('Durations are whole minutes, or -1 for permanent.', 'bad');
      if (!writeTemplates(store(), fleetId, kept)) return toast('This window cannot store anything, so the templates were not saved.', 'bad');
      toast('Templates saved.');
      dialog.close();
    };
    const clear = async () => {
      if (!(await confirmBox('Clear all templates?', 'Every ban template for this fleet is deleted from this computer.', 'Clear all'))) return;
      if (!writeTemplates(store(), fleetId, [])) return toast('This window cannot change its storage.', 'bad');
      rows.replaceChildren();
      toast('Templates cleared.');
    };
    dialog.append(h('h2', { text: 'Ban templates for this fleet' }),
      h('p', { class: 'muted', text: 'Kept on this computer only. Mod Bench and classic\'s ban dialog both offer them.' }), rows,
      h('div', { class: 'confirm-actions' }, h('button', { type: 'button', text: 'Add template', onclick: () => addRow() }),
        h('button', { type: 'button', class: 'danger', text: 'Clear all', onclick: clear }), h('span', { class: 'grow' }),
        h('button', { type: 'button', text: 'Cancel', onclick: () => dialog.close() }), h('button', { type: 'button', class: 'primary', text: 'Save', onclick: save })));
    dialog.addEventListener('close', () => { dialog.remove(); resolve(); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function unban(button, userId, name, after, call) {
  if (!(await confirmBox(`Unban ${name}?`, 'Their active ban in this fleet ends now.', 'Unban'))) return;
  if (await act(button, () => call('moderation.unban', { userId }), `${name} unbanned.`) && call.current()) after?.();
}

// A player's bans and the reports against them, with Unban on an active ban. `onBans` gets
// the player.bans answer (or the Error it threw).
function history(userId, name, call, onBans) {
  const node = card(null, loading('Loading history'));
  const mine = state.ticket; // the case this belongs to; a newer pick drops the answer
  const draw = async () => {
    if (!userId) return node.replaceChildren(h('h3', { text: 'History' }), h('p', { class: 'muted', text: 'No player id on this record.' }));
    const [bans, against] = await Promise.all([
      call('player.bans', { userId, include_expired: true, include_revoked: true }).catch((err) => err),
      call('reports.againstUser', { userId, limit: 50 }).catch((err) => err),
    ]);
    if (mine !== state.ticket) return;
    onBans?.(bans);
    const banList = bans instanceof Error ? failure(bans) : h('ul', { class: 'history' }, list(bans?.items).length
      ? list(bans.items).map((ban) => {
        const [kind, label] = banState(ban);
        const button = active(ban) && h('button', { type: 'button', text: 'Unban', onclick: (e) => unban(e.target, userId, name, refresh, call) });
        return h('li', {}, h('div', { class: 'row' }, h('span', { class: `pill ${kind}`, text: label }), h('span', { class: 'muted', text: `${ago(ban.timestamp)} · ${expiry(ban)}` }), button),
          h('span', { text: ban.reason ?? 'No reason' }));
      }) : h('li', { class: 'muted', text: 'No bans.' }));
    const reportList = against instanceof Error ? failure(against) : h('ul', { class: 'history' }, list(against?.items).length
      ? list(against.items).map((r) => h('li', {}, h('span', { class: 'muted', text: `${ago(r.created)} · by ${r.reporting_username ?? r.reporting_player_id ?? '?'}` }),
        h('span', { text: r.reason ?? '' }), r.comments && h('small', { class: 'muted', text: r.comments })))
      : h('li', { class: 'muted', text: 'No reports.' }));
    const count = (data) => (data instanceof Error ? '' : ` (${list(data?.items).length})`);
    const badge = bans instanceof Error ? h('span', { class: 'pill', text: 'Ban status unknown' })
      : list(bans?.items).some(active) ? h('span', { class: 'pill active', text: 'Banned now' }) : h('span', { class: 'pill ok', text: 'Not banned' });
    node.replaceChildren(h('div', { class: 'row' }, h('h2', { text: `${name}'s record` }), badge),
    h('div', { class: 'grid2' }, h('div', {}, h('h3', { text: `Bans${count(bans)}` }), banList),
      h('div', {}, h('h3', { text: `Reports against${count(against)}` }), reportList)));
  };
  draw();
  return node;
}

// After a write: fetch the queue again but keep the case on screen.
async function refresh() {
  const keep = state.selected;
  await loadQueue();
  const again = keep && [...state.reports, ...state.bans].find((item) => idOf(item) === idOf(keep));
  if (again) select(again);
}

// ── Cases ───────────────────────────────────────────────────────────────────────────────
function reportCase(report, call) {
  const name = report.reported_username ?? report.reported_player_id ?? 'Unknown player';
  const note = h('textarea', { 'aria-label': 'Moderator note on this report' });
  note.value = report.comments ?? '';
  const save = h('button', { type: 'button', text: 'Save note' });
  save.addEventListener('click', async () => {
    if (await act(save, () => call('reports.update', { reportId: report.report_id }, { comments: note.value }), 'Note saved.')) report.comments = note.value;
  });
  const dismiss = h('button', { type: 'button', class: 'danger', text: 'Dismiss report' });
  dismiss.addEventListener('click', () => dismissReport(report, dismiss, call));
  // After a ban in several fleets the per-fleet results stay on screen instead of a refresh.
  const form = report.reported_username && banForm({ username: report.reported_username, reason: report.reason ?? '', call,
    onBanned: (info) => (info?.many ? null : refresh()) });
  return [
    h('div', { class: 'title' }, h('h1', { text: name }), h('span', { class: 'muted', text: `reported ${ago(report.created)}` })),
    card('Report', details([['Reported by', report.reporting_username ?? report.reporting_player_id], ['Reason', report.reason],
      ['Created', report.created ? new Date(parseTime(report.created)).toLocaleString() : '']]),
    field('Note', note), h('div', { class: 'row' }, save, h('span', { class: 'grow' }), dismiss)),
    card(`Ban ${name}`, form || h('p', { class: 'muted', text: 'This report has no username, so it cannot be banned from here.' })),
    history(report.reported_player_id, name, call, form ? form.suggest : null),
  ];
}

async function dismissReport(report, button, call) {
  const name = report.reported_username ?? 'this player';
  if (!(await confirmBox('Dismiss this report?', `The report on ${name} is deleted for everyone.`, 'Dismiss'))) return;
  if (!(await act(button, () => call('reports.delete', { reportId: report.report_id }), 'Report dismissed.')) || !call.current()) return;
  const items = shownItems();
  const next = items[items.findIndex((item) => item.report_id === report.report_id) + 1];
  state.reports = state.reports.filter((item) => item.report_id !== report.report_id);
  drawQueue();
  if (next) select(next); else setMode('reports');
}

function banCase(ban, call) {
  const name = ban.username ?? ban.user_id ?? 'Unknown player';
  const [kind, label] = banState(ban);
  const edit = card('Edit ban', loading('Loading ban'));
  (async () => {
    const mine = state.ticket;
    try {
      const full = { ...ban, ...(await call('moderation.getBan', { banId: ban.ban_id })) };
      if (mine !== state.ticket) return;
      const reason = h('textarea', { 'aria-label': 'Ban reason' });
      reason.value = full.reason ?? '';
      const duration = h('input', { type: 'number', step: 1, 'aria-label': 'Duration in minutes, -1 for permanent' });
      duration.value = String(full.duration ?? -1);
      const comments = h('textarea', { 'aria-label': 'Moderator comments' });
      comments.value = full.comments ?? '';
      const save = h('button', { type: 'button', class: 'primary', text: 'Save changes' });
      save.addEventListener('click', async () => {
        const body = { reason: reason.value, duration: Number(duration.value), comments: comments.value };
        if (!Number.isFinite(body.duration)) return toast('Enter a duration in minutes.', 'bad');
        if (!(await confirmBox('Update this ban?', `${name}: ${body.duration === -1 ? 'permanent' : `${body.duration} minutes`}.`, 'Save', false))) return;
        if (await act(save, () => call('moderation.updateBan', { banId: ban.ban_id }, body), 'Ban updated.') && call.current()) refresh();
      });
      const lift = active(ban) && h('button', { type: 'button', class: 'danger', text: 'Unban', onclick: (e) => unban(e.target, ban.user_id, name, refresh, call) });
      edit.replaceChildren(h('h3', { text: 'Edit ban' }), field('Reason', reason), field('Duration (minutes from the start; -1 = permanent)', duration),
        field('Comments', comments), h('div', { class: 'row' }, save, h('span', { class: 'grow' }), lift));
    } catch (err) { if (mine === state.ticket) edit.replaceChildren(h('h3', { text: 'Edit ban' }), failure(err)); }
  })();
  return [
    h('div', { class: 'title' }, h('h1', { text: name }), h('span', { class: `pill ${kind}`, text: label })),
    card('Ban', details([['Reason', ban.reason], ['Banned', ban.timestamp ? `${new Date(parseTime(ban.timestamp)).toLocaleString()} (${ago(ban.timestamp)})` : ''],
      ['Expires', expiry(ban)], ['Banned by', ban.created_by], ['Ban id', ban.ban_id]])),
    edit,
    history(ban.user_id, name, call),
  ];
}

function newBanCase() {
  state.selected = null;
  drawQueue();
  const call = caseApi();
  const names = h('datalist', { id: 'player-names' });
  const username = h('input', { type: 'search', list: 'player-names', placeholder: 'Username', 'aria-label': 'Username to ban', autocomplete: 'off' });
  let ticket = 0;
  username.addEventListener('input', async () => {
    const mine = ++ticket;
    if (username.value.trim().length < 2) return;
    try {
      const data = await api('player.search', { username: username.value.trim(), limit: 8 });
      if (mine !== ticket) return;
      names.replaceChildren(...list(data?.items).map((item) => h('option', { value: typeof item === 'string' ? item : item.username ?? '' })));
    } catch { /* suggestions only */ }
  });
  $('case').replaceChildren(h('div', { class: 'title' }, h('h1', { text: 'Ban a player' })),
    card(null, field('Player', username), names, banForm({ username, call, onBanned: (info) => { if (!info?.many) { username.value = ''; loadQueue(); } } })));
  username.focus();
}

function select(item) {
  state.selected = item;
  const call = caseApi();
  drawQueue();
  $('case').replaceChildren(...(item.report_id ? reportCase(item, call) : banCase(item, call)));
  $('case').scrollTop = 0;
  // A short line for screen readers, not the whole case on every j/k.
  const items = shownItems();
  $('announce').textContent = `${item.report_id ? 'Report on' : 'Ban of'} ${item.reported_username ?? item.username ?? 'unknown player'}, ${items.findIndex((i) => idOf(i) === idOf(item)) + 1} of ${items.length}`;
}

// ── Bulk views ──────────────────────────────────────────────────────────────────────────
// Both draw over the case; the queue stays, and picking from it (or j/k) leaves the view.
function bulkView(title) {
  state.selected = null;
  drawQueue();
  const call = caseApi();
  $('case').replaceChildren(h('div', { class: 'title' }, h('h1', { text: title })));
  $('case').scrollTop = 0;
  return call;
}

// Active bans, soonest to end first: extend, shorten or lift the ticked ones, one request each.
function reviewView() {
  const call = bulkView('Review bans');
  if (state.errors.bans) return $('case').append(card(null, failure(state.errors.bans)));
  const results = new Map(); // ban_id → outcome of the last run, kept across redraws
  const chosen = new Set();
  const permanent = h('input', { type: 'checkbox' });
  const noReason = h('input', { type: 'checkbox' });
  const hours = h('input', { type: 'number', min: 1, step: 1, 'aria-label': 'Hours to extend or shorten by' });
  hours.value = '24';
  const all = h('input', { type: 'checkbox', 'aria-label': 'Select every ban shown' });
  const rows = h('tbody');
  const count = h('span', { class: 'muted' });
  const summary = h('p', { class: 'muted' });
  let shown = [];
  const picked = () => shown.filter((ban) => chosen.has(ban.ban_id));
  const recount = () => { count.textContent = `${picked().length} of ${shown.length} selected`; all.checked = shown.length > 0 && picked().length === shown.length; };
  const draw = () => {
    shown = reviewBans(state.bans, { parse: parseTime, permanent: permanent.checked, noReason: noReason.checked });
    rows.replaceChildren(...(shown.length ? shown.map((ban) => {
      const name = ban.username ?? ban.user_id ?? 'Unknown player';
      const box = h('input', { type: 'checkbox', 'aria-label': `Select ${name}` });
      box.checked = chosen.has(ban.ban_id);
      box.addEventListener('change', () => { if (box.checked) chosen.add(ban.ban_id); else chosen.delete(ban.ban_id); recount(); });
      const result = results.get(ban.ban_id);
      const reason = String(ban.reason ?? '').trim();
      return h('tr', {}, h('td', {}, box), h('td', { text: name }), h('td', { text: expiry(ban) }),
        h('td', { class: reason ? null : 'muted', text: reason || 'No reason' }), h('td', {}, result && resultLine(null, result)));
    }) : [h('tr', {}, h('td', { colspan: 5, class: 'muted', text: 'No active bans match.' }))]));
    recount();
  };
  all.addEventListener('change', () => { for (const ban of shown) { if (all.checked) chosen.add(ban.ban_id); else chosen.delete(ban.ban_id); } draw(); });
  permanent.addEventListener('change', draw);
  noReason.addEventListener('change', draw);

  const buttons = [];
  const run = async (kind) => {
    const targets = picked();
    if (!targets.length) return toast('Select at least one ban.', 'bad');
    const n = Number(hours.value);
    if (kind !== 'lift' && !(Number.isInteger(n) && n > 0)) return toast('Enter a whole number of hours.', 'bad');
    const what = { extend: `Extend by ${n} h`, shorten: `Shorten by ${n} h`, lift: 'Lift' }[kind];
    const plural = targets.length === 1 ? 'ban' : 'bans';
    const text = kind === 'lift' ? 'Each player\'s active ban in this fleet ends now.' : 'Each ban\'s end moves. Permanent bans are skipped.';
    if (!(await confirmBox(`${what}: ${targets.length} ${plural}?`, text, what, kind !== 'extend'))) return;
    for (const button of buttons) button.disabled = true;
    summary.textContent = 'Working…';
    const outcomes = await runEach(targets, async (ban) => {
      if (kind === 'lift') return call('moderation.unban', { userId: ban.user_id });
      // The edit replaces reason, duration and comments together (as classic sends it), so read the ban first.
      const full = { ...ban, ...(await call('moderation.getBan', { banId: ban.ban_id })) };
      const next = shiftedDuration(full, (kind === 'extend' ? 60 : -60) * n, parseTime);
      if (next.skip) return next;
      return call('moderation.updateBan', { banId: ban.ban_id }, { reason: full.reason ?? '', duration: next.duration, comments: full.comments ?? '' });
    }, (ban, result) => { results.set(ban.ban_id, result); draw(); });
    for (const button of buttons) button.disabled = false;
    summary.textContent = `${what}: ${tally(outcomes).text}. Reload (r) to see the new end times.`;
    tallyToast(what, outcomes);
  };
  buttons.push(h('button', { type: 'button', text: 'Extend', onclick: () => run('extend') }),
    h('button', { type: 'button', text: 'Shorten', onclick: () => run('shorten') }),
    h('button', { type: 'button', class: 'danger', text: 'Lift', onclick: () => run('lift') }));
  $('case').append(card(null,
    h('div', { class: 'row' }, h('label', { class: 'check' }, permanent, 'Permanent only'), h('label', { class: 'check' }, noReason, 'No reason only'),
      h('span', { class: 'grow' }), count),
    h('div', { class: 'row' }, field('Hours', hours), ...buttons), summary,
    h('div', { class: 'table-wrap' }, h('table', { class: 'bulk' },
      h('thead', {}, h('tr', {}, h('th', {}, all), h('th', { text: 'Player' }), h('th', { text: 'Ends' }), h('th', { text: 'Reason' }), h('th', { text: 'Result' }))), rows))));
  draw();
}

// The open reports grouped by accused player: ban once, then dismiss each of their reports.
function triageView() {
  const call = bulkView('Repeat offenders');
  if (state.errors.reports) return $('case').append(card(null, failure(state.errors.reports)));
  const groups = groupReports(state.reports);
  $('case').append(h('p', { class: 'muted', text: `Grouped from the ${state.reports.length} loaded report${state.reports.length === 1 ? '' : 's'}. `
    + `The queue reads at most ${REPORT_LIMIT}, so "Ban and dismiss all" dismisses only the reports listed here, never any beyond them.` }));
  if (!groups.length) return $('case').append(h('p', { class: 'empty', text: 'No reports. Nice.' }));
  for (const group of groups) {
    const name = group.username ?? group.userId ?? 'Unknown player';
    const n = group.reports.length;
    const results = h('ul', { class: 'results' });
    const host = h('div');
    const open = h('button', { type: 'button', class: 'danger', text: 'Ban and dismiss all…', disabled: !group.username });
    open.addEventListener('click', () => {
      open.hidden = true;
      host.replaceChildren(banForm({ username: group.username, reason: group.reports[0].reason ?? '', call, submitText: 'Ban and dismiss all',
        note: `Then the ${n} loaded report${n === 1 ? '' : 's'} on ${name} ${n === 1 ? 'is' : 'are'} dismissed.`,
        onBanned: () => dismissAll(group.reports, name, results, call) }));
    });
    $('case').append(card(null,
      h('div', { class: 'row' }, h('h2', { text: name }), h('span', { class: 'pill active', text: `${n} report${n === 1 ? '' : 's'}` })),
      h('ul', { class: 'history' }, group.reports.map((r) => h('li', {}, h('span', { class: 'muted', text: `${ago(r.created)} · by ${r.reporting_username ?? r.reporting_player_id ?? '?'}` }),
        h('span', { text: r.reason ?? 'No reason' })))),
      group.username ? null : h('p', { class: 'muted', text: 'These reports have no username, so the player cannot be banned from here.' }),
      h('div', { class: 'row' }, open), host, results));
  }
}

async function dismissAll(reports, name, results, call) {
  const outcomes = await runEach(reports, (r) => call('reports.delete', { reportId: r.report_id }), (r, result) => {
    results.append(h('li', {}, resultLine(`Report by ${r.reporting_username ?? r.reporting_player_id ?? '?'}`, result)));
    if (result.kind === 'ok' && call.current()) state.reports = state.reports.filter((item) => item.report_id !== r.report_id);
  });
  if (!call.current()) return;
  drawQueue();
  tallyToast(`Reports on ${name}`, outcomes);
  const failed = reports.filter((r, i) => outcomes[i].kind !== 'ok');
  if (!failed.length) return;
  const row = h('li', {}, h('button', { type: 'button', text: `Retry the ${failed.length} not dismissed`,
    onclick: () => { row.remove(); dismissAll(failed, name, results, call); } }));
  results.append(row);
}

// ── Start-up and controls ───────────────────────────────────────────────────────────────
async function start() {
  clearCase();
  const keys = await loadKeys();
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = keys.find((key) => key.id === prefs.get('credential'))?.id ?? keys[0]?.id ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Add an API key to start.' }),
      h('button', { type: 'button', class: 'primary', text: 'Add an API key', onclick: () => manageKeys().catch(report) })));
  }
  $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Loading fleets…' }), loading('Loading fleets')));
  const fleets = await fillFleets($('fleet'));
  if (!fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  state.fleetId = $('fleet').value;
  await loadQueue();
}
const report = (err) => toast(message(err), 'bad');
// A start-up failure leaves nothing to work with, so it takes the case area and offers Retry.
const startFailed = (err) => $('case').replaceChildren(h('div', { class: 'empty' }, failure(err),
  h('button', { type: 'button', class: 'primary', text: 'Retry', onclick: () => start().catch(startFailed) })));

$('fleet').addEventListener('change', () => { clearCase(); state.fleetId = $('fleet').value; loadQueue().catch(report); });
$('mode-reports').addEventListener('click', () => setMode('reports'));
$('mode-bans').addEventListener('click', () => setMode('bans'));
$('ban-new').addEventListener('click', newBanCase);
$('view-review').addEventListener('click', reviewView);
$('view-triage').addEventListener('click', triageView);
$('filter').addEventListener('input', drawQueue);
$('all-bans').addEventListener('change', drawQueue);
$('reload').addEventListener('click', () => loadQueue().catch(report));
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); start().catch(startFailed); });
document.addEventListener('keydown', (event) => {
  if (event.target.closest('input, textarea, select, dialog') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'j') move(1);
  else if (event.key === 'k') move(-1);
  else if (event.key === 'r') loadQueue().catch(report);
  else if (event.key === 'b') ($('case').querySelector('.ban-form textarea') ?? $('ban-new')).focus();
  else if (event.key === 'd' && state.selected?.report_id) dismissReport(state.selected, null, state.call);
  else return;
  event.preventDefault();
});
watchKeys(() => start().catch(startFailed));
start().catch(startFailed);
