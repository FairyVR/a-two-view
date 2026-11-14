// Mod Bench: work a fleet's report queue and bans. Every write is the same request classic
// makes (which mirrors the official dashboard), and the server decides what this key may do.
import { $, act, ago, api, card, confirmBox, credentialId, failure, field, fillFleets, h, list, loadKeys, loading, manageKeys, message, openSettings, parseTime, prefs, toast, useKey, watchKeys }
  from './core.js';

const DURATIONS = [[30, '30 min'], [60, '1 hour'], [1440, '1 day'], [10080, '7 days'], [43200, '30 days'], [-1, 'Permanent']];
const active = (ban) => !ban.revoked && (!ban.expiration || parseTime(ban.expiration) > Date.now());
// `errors` holds a failed queue read per mode, shown in the queue instead of an empty list.
const state = { fleetId: null, mode: 'reports', reports: [], bans: [], errors: {}, selected: null, ticket: 0, call: null, load: 0 };

// A case calls the API only for the fleet and key it was drawn for, and only while it is the
// case on screen: once the case, fleet or key changes, its calls are refused, not sent.
function caseApi() {
  const fleetId = state.fleetId;
  const key = credentialId;
  const mine = ++state.ticket;
  const call = (endpointId, params = {}, body) => (call.current()
    ? api(endpointId, { ...params, fleetId }, body, key)
    : Promise.reject(new Error('This case is out of date (the fleet or key changed), so nothing was sent.')));
  call.current = () => mine === state.ticket;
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
    api('reports.list', { fleetId, limit: 1000 }).catch((err) => err),
    api('moderation.bans', { fleetId, include_revoked: true, include_expired: true }).catch((err) => err),
  ]);
  if (mine !== state.load) return;
  state.reports = reports instanceof Error ? [] : list(reports?.items).sort((a, b) => (parseTime(b.created) || 0) - (parseTime(a.created) || 0));
  state.bans = bans instanceof Error ? [] : list(bans?.bans).sort((a, b) => (parseTime(b.timestamp) || 0) - (parseTime(a.timestamp) || 0));
  state.errors = { reports: reports instanceof Error ? reports : null, bans: bans instanceof Error ? bans : null };
  setMode(state.mode);
}

// ── Pieces of a case ────────────────────────────────────────────────────────────────────
// The ban form: reason, a duration, and the ban. `username` may be an input for a new ban.
function banForm({ username, reason = '', onBanned, call }) {
  const reasonBox = h('textarea', { 'aria-label': 'Reason for the ban', placeholder: 'Reason (the player may see this)' });
  reasonBox.value = reason;
  let minutes = 1440;
  const custom = h('input', { type: 'number', min: 1, step: 1, placeholder: 'minutes', 'aria-label': 'Custom duration in minutes', hidden: true });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Duration' });
  const pick = (value) => {
    minutes = value;
    custom.hidden = value !== 'custom';
    for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip.dataset.value === String(value)));
  };
  chips.append(...[...DURATIONS, ['custom', 'Custom']].map(([value, label]) =>
    h('button', { type: 'button', 'data-value': value, text: label, onclick: () => pick(value) })));
  pick(1440);
  const submit = h('button', { type: 'button', class: 'danger', text: 'Ban' });
  submit.addEventListener('click', async () => {
    const name = (typeof username === 'string' ? username : username.value).trim();
    const duration = minutes === 'custom' ? Number(custom.value) : minutes;
    if (!name) return toast('Enter the player to ban.', 'bad');
    if (!reasonBox.value.trim()) return toast('Enter a reason.', 'bad');
    if (!Number.isInteger(duration) || (duration <= 0 && duration !== -1)) return toast('Enter a whole number of minutes.', 'bad');
    const label = DURATIONS.find(([value]) => value === duration)?.[1] ?? `${duration} minutes`;
    if (!(await confirmBox(`Ban ${name}?`, `${label}. Reason: ${reasonBox.value.trim()}`, 'Ban'))) return;
    const ok = await act(submit, () => call('moderation.banByUsername', {}, { username: name, reason: reasonBox.value, duration }), `${name} banned (${label}).`);
    if (ok && call.current()) onBanned?.();
  });
  return h('div', { class: 'ban-form' }, field('Reason', reasonBox), field('Duration', chips), custom, h('div', { class: 'row' }, submit));
}

async function unban(button, userId, name, after, call) {
  if (!(await confirmBox(`Unban ${name}?`, 'Their active ban in this fleet ends now.', 'Unban'))) return;
  if (await act(button, () => call('moderation.unban', { userId }), `${name} unbanned.`) && call.current()) after?.();
}

// A player's bans and the reports against them, with Unban on an active ban.
function history(userId, name, call) {
  const node = card(null, loading('Loading history'));
  const mine = state.ticket; // the case this belongs to; a newer pick drops the answer
  const draw = async () => {
    if (!userId) return node.replaceChildren(h('h3', { text: 'History' }), h('p', { class: 'muted', text: 'No player id on this record.' }));
    const [bans, against] = await Promise.all([
      call('player.bans', { userId, include_expired: true, include_revoked: true }).catch((err) => err),
      call('reports.againstUser', { userId, limit: 50 }).catch((err) => err),
    ]);
    if (mine !== state.ticket) return;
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
  return [
    h('div', { class: 'title' }, h('h1', { text: name }), h('span', { class: 'muted', text: `reported ${ago(report.created)}` })),
    card('Report', details([['Reported by', report.reporting_username ?? report.reporting_player_id], ['Reason', report.reason],
      ['Created', report.created ? new Date(parseTime(report.created)).toLocaleString() : '']]),
    field('Note', note), h('div', { class: 'row' }, save, h('span', { class: 'grow' }), dismiss)),
    card(`Ban ${name}`, report.reported_username
      ? banForm({ username: report.reported_username, reason: report.reason ?? '', onBanned: refresh, call })
      : h('p', { class: 'muted', text: 'This report has no username, so it cannot be banned from here.' })),
    history(report.reported_player_id, name, call),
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
    card(null, field('Player', username), names, banForm({ username, call, onBanned: () => { username.value = ''; loadQueue(); } })));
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
  const fleets = await fillFleets($('fleet'));
  if (!fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  state.fleetId = $('fleet').value;
  await loadQueue();
}
const report = (err) => toast(message(err), 'bad');

$('fleet').addEventListener('change', () => { clearCase(); state.fleetId = $('fleet').value; loadQueue().catch(report); });
$('mode-reports').addEventListener('click', () => setMode('reports'));
$('mode-bans').addEventListener('click', () => setMode('bans'));
$('ban-new').addEventListener('click', newBanCase);
$('filter').addEventListener('input', drawQueue);
$('all-bans').addEventListener('change', drawQueue);
$('reload').addEventListener('click', () => loadQueue().catch(report));
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); start().catch(report); });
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
watchKeys(() => start().catch(report));
start().catch(report);
