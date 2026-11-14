// Bulk Tools: do one thing to many. Station settings: a template applied to several stations,
// dry run first, a local snapshot before every apply, one-click revert. People: ban or give a
// role to a pasted list of usernames. Every write is the call classic makes (AGENTS.md):
// station.config.set gets changed keys as strings, station.config.delete an array of names,
// moderation.banByUsername and roles.assign the bodies classic sends.
import { $, api, card, confirmBox, credentialId, failure, field, fillFleets, h, list, loadKeys, loading, manageKeys, message, openSettings, prefs, stationState, toast, useKey, watchKeys }
  from './core.js';
import { configStrings, saveEdits } from './config.js';
import { formatTemplate, outcome, parseNames, parseTemplate, plan, sameEdits } from './logic.js';

const state = { fleetId: null, fleet: null, tab: prefs.get('tab') === 'people' ? 'people' : 'settings', busy: false,
  picked: new Set(), draft: '', names: '', roles: null, ticket: 0, loading: 0 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const short = (value) => (value.length > 80 ? `${value.slice(0, 80)}…` : value);
const stations = () => list(state.fleet?.stations);
const when = (at) => new Date(at).toLocaleString();

// Templates and the snapshot live in this window's storage. A snapshot that cannot be saved
// stops the apply, so there is never a change without a way back.
const store = {
  read(name, fallback) { try { return JSON.parse(localStorage.getItem(`bulktools.${name}`)) ?? fallback; } catch { return fallback; } },
  write(name, value) { try { localStorage.setItem(`bulktools.${name}`, JSON.stringify(value)); return true; } catch { return false; } },
  clear() { try { localStorage.removeItem('bulktools.templates'); localStorage.removeItem('bulktools.snapshot'); } catch { /* nothing stored */ } },
};

const readConfig = async (stationId, key) =>
  configStrings(await api('station.config.get', { stationId, include_fleet_config: false, include_event_config: false }, undefined, key));

function setBusy(on) {
  state.busy = on;
  for (const id of ['fleet', 'credential', 'reload', 'tab-settings', 'tab-people']) $(id).disabled = on;
  for (const set of document.querySelectorAll('fieldset.work')) set.disabled = on;
}
const button = (text, onclick, kind) => h('button', { type: 'button', class: kind, text, onclick });
const retry = (err, again) => card(null, failure(err), h('div', { class: 'row' }, button('Retry', again)));

// A result cell that a run fills in: ok, skip, refused, error, busy.
function mark(row, kind, text) {
  row.cell.replaceChildren(h('span', { class: 'result' }, h('span', { class: `pill ${kind}`, text: kind === 'busy' ? 'working' : kind }), text && h('span', { text })));
}

// ── Station settings ────────────────────────────────────────────────────────────────────
function settingsView() {
  const results = h('div', { class: 'card', 'aria-live': 'polite' }, h('h3', { text: 'Dry run and results' }),
    h('p', { class: 'note', text: 'Dry run reads each station and lists what would change. Nothing is written until you apply.' }));
  const stale = () => {
    state.ticket += 1;
    results.replaceChildren(h('h3', { text: 'Dry run and results' }), h('p', { class: 'note', text: 'Changed since the dry run. Dry run again to see what would change.' }));
  };

  const boxes = stations().map((station) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = state.picked.has(station.station_id);
    box.addEventListener('change', () => { if (box.checked) state.picked.add(station.station_id); else state.picked.delete(station.station_id); stale(); });
    const [kind, label] = stationState(station);
    return [station, box, h('label', {}, box, h('span', {}, h('i', { class: `dot ${kind}` }), station.station_name ?? station.station_id), h('small', { text: label }))];
  });
  const all = (on) => { for (const [station, box] of boxes) { box.checked = on; if (on) state.picked.add(station.station_id); else state.picked.delete(station.station_id); } stale(); };

  const templates = store.read('templates', {});
  const names = Object.keys(templates).sort();
  const saved = h('select', { 'aria-label': 'Saved templates' }, h('option', { value: '', text: names.length ? 'Saved templates…' : 'No saved templates' }),
    ...names.map((name) => h('option', { value: name, text: name })));
  const text = h('textarea', { class: 'mono', 'aria-label': 'Template', spellcheck: 'false',
    placeholder: 'One setting per line, or a JSON object:\nconfig.stationConfig.StationAnnouncement = Welcome\nconfig.gateKeeperVolumes.officeLocked = true' });
  text.value = state.draft;
  text.addEventListener('input', () => { state.draft = text.value; stale(); });
  const name = h('input', { type: 'text', placeholder: 'Template name', 'aria-label': 'Template name' });
  saved.addEventListener('change', () => {
    if (!saved.value) return;
    text.value = state.draft = formatTemplate(templates[saved.value] ?? {});
    name.value = saved.value;
    stale();
  });
  const from = h('select', { 'aria-label': 'Station to copy settings from' },
    ...stations().map((station) => h('option', { value: station.station_id, text: station.station_name ?? station.station_id })));
  const copy = button('Copy its settings', async () => {
    copy.disabled = true;
    try {
      const config = await readConfig(from.value, credentialId);
      if (!text.isConnected) return; // the view was redrawn (fleet, key or tab changed) meanwhile
      text.value = state.draft = formatTemplate(config);
      stale();
      toast('Copied the station\'s own settings (not the fleet\'s). Restart is never copied.');
    } catch (err) { toast(err?.refused ? 'This key is not allowed to read that station\'s settings.' : message(err), 'bad'); } finally { copy.disabled = false; }
  });
  copy.disabled = !stations().length;
  const save = button('Save template', () => {
    let map;
    try { map = parseTemplate(text.value); } catch (err) { return toast(message(err), 'bad'); }
    if (!name.value.trim()) return toast('Give the template a name.', 'bad');
    if (!Object.keys(map).length) return toast('The template is empty.', 'bad');
    if (!store.write('templates', { ...templates, [name.value.trim()]: map })) return toast('This window cannot store anything, so the template was not saved.', 'bad');
    toast(`Saved "${name.value.trim()}".`);
    draw();
  });
  const remove = button('Delete template', () => {
    if (!saved.value) return toast('Pick a saved template first.', 'bad');
    const rest = { ...templates };
    delete rest[saved.value];
    store.write('templates', rest);
    draw();
  });
  const clear = button('Clear saved', async () => {
    if (!(await confirmBox('Clear saved templates and the snapshot?', 'Removes every template and the revert snapshot stored on this computer. Stations are not changed.', 'Clear'))) return;
    store.clear();
    draw();
  });

  return h('fieldset', { class: 'work' },
    card('Stations', boxes.length ? h('div', { class: 'picks' }, boxes.map(([, , label]) => label)) : h('p', { class: 'note', text: 'This fleet has no stations.' }),
      boxes.length ? h('div', { class: 'row' }, button('Select all', () => all(true)), button('Select none', () => all(false)),
        h('span', { class: 'note', text: 'Offline stations take settings too; they apply when the station starts.' })) : null),
    card('Template', h('div', { class: 'row' }, saved, remove, h('span', { class: 'grow' }), clear),
      text,
      h('div', { class: 'row' }, field('Copy from a station', from), copy),
      h('div', { class: 'row' }, name, save),
      h('p', { class: 'note', text: 'Values are sent as text, only where a station differs. config.manualResetTrigger (restart) is always left out.' }),
      h('div', { class: 'row' }, button('Dry run', () => dryRun('apply', results), 'primary'))),
    results, snapshotCard(results));
}

function snapshotCard(results) {
  const snap = store.read('snapshot', null);
  const count = Object.keys(snap?.stations ?? {}).length;
  const node = card('Snapshot', snap ? h('p', { text: `Saved ${when(snap.at)}: ${plural(count, 'station')} in ${snap.fleetName ?? snap.fleetId}, as they were before the latest apply.` })
    : h('p', { class: 'note', text: 'None yet. One is saved on this computer before every apply.' }),
  snap && count ? h('div', { class: 'row' }, button('Dry run revert', () => dryRun('revert', results))) : null);
  node.classList.add('snapshot');
  return node;
}

// Reads every target and lists what would change. `apply` sets the template where it differs;
// `revert` makes each station match its snapshot exactly (sets and deletes).
async function dryRun(mode, results) {
  let wanted = null;
  let targets;
  if (mode === 'apply') {
    try { wanted = parseTemplate(state.draft); } catch (err) { return toast(message(err), 'bad'); }
    if (!Object.keys(wanted).length) return toast('The template is empty.', 'bad');
    targets = stations().filter((station) => state.picked.has(station.station_id))
      .map((station) => ({ id: station.station_id, name: station.station_name ?? station.station_id, wanted }));
    if (!targets.length) return toast('Tick at least one station.', 'bad');
  } else {
    targets = Object.entries(store.read('snapshot', null)?.stations ?? {}).map(([id, item]) => ({ id, name: item.name ?? id, wanted: item.config ?? {} }));
  }
  const mine = ++state.ticket;
  const key = credentialId;
  results.replaceChildren(h('h3', { text: 'Dry run and results' }), loading('Reading station settings'));
  const rows = await Promise.all(targets.map(async (target) => {
    try {
      const current = await readConfig(target.id, key);
      return { ...target, key, edits: plan(current, target.wanted, mode === 'revert') };
    } catch (err) { return { ...target, key, err }; }
  }));
  if (mine !== state.ticket) return;
  drawPlan(mode, rows, results);
}

function drawPlan(mode, rows, results) {
  const change = ([key, value]) => h('li', {}, `${key}: `, value == null ? h('span', { class: 'del', text: 'remove' }) : h('span', { text: short(value) }));
  const body = rows.map((row) => {
    row.cell = h('td');
    const keys = [...(row.edits ?? [])];
    const shown = h('ul', { class: 'changes' }, keys.slice(0, 40).map(change), keys.length > 40 ? h('li', { class: 'note', text: `and ${keys.length - 40} more` }) : null);
    if (row.err) mark(row, ...outcome(row.err));
    else if (!keys.length) mark(row, 'skip', 'Already matches');
    return h('tr', {}, h('td', { text: row.name }), h('td', {}, row.err ? 'Could not read' : keys.length ? shown : '–'), row.cell);
  });
  const todo = rows.filter((row) => row.edits?.size);
  const verb = mode === 'apply' ? 'Apply' : 'Revert';
  const go = button(`${verb} on ${plural(todo.length, 'station')}`, () => run(mode, todo, go, results), mode === 'apply' ? 'primary' : 'danger');
  go.disabled = !todo.length;
  results.replaceChildren(h('h3', { text: mode === 'apply' ? 'Dry run: apply template' : 'Dry run: revert to snapshot' }),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Station' }), h('th', { text: 'Would change' }), h('th', { text: 'Result' }))), h('tbody', {}, body)),
    h('div', { class: 'row' }, go));
}

async function run(mode, rows, go, results) {
  const changes = rows.reduce((sum, row) => sum + row.edits.size, 0);
  const prior = store.read('snapshot', null);
  const text = mode === 'apply'
    ? `Each station's current settings are saved on this computer first, so you can revert.${prior ? ` This replaces the snapshot from ${when(prior.at)}.` : ''}`
    : 'Each station goes back to the settings in the snapshot: changed keys are set back and keys added since are removed.';
  const verb = mode === 'apply' ? 'Apply' : 'Revert';
  if (!(await confirmBox(`${verb} ${plural(changes, 'change')} on ${plural(rows.length, 'station')}?`, text, verb, mode !== 'apply'))) return;
  // The page may have been redrawn for another key or fleet while the question was open.
  const { key } = rows[0];
  if (!go.isConnected || credentialId !== key) return toast('The page changed while the question was open. Dry run again.', 'bad');
  setBusy(true);
  go.disabled = true;
  try {
    for (const row of rows) mark(row, 'busy', 'Reading');
    // Read again: the dry run may be minutes old. Only what it showed is sent; a station that
    // changed since is left alone until another dry run shows its new plan.
    const now = await Promise.all(rows.map((row) => readConfig(row.id, key).catch((err) => err)));
    const ready = rows.filter((row, index) => {
      if (now[index] instanceof Error) { mark(row, ...outcome(now[index])); return false; }
      row.now = now[index];
      const edits = plan(row.now, row.wanted, mode === 'revert');
      if (!edits.size) { mark(row, 'skip', 'Already matches'); return false; }
      if (!sameEdits(edits, row.edits)) { mark(row, 'skip', 'Changed since the dry run. Dry run again.'); return false; }
      return true;
    });
    // The snapshot is replaced only when something will be written, so a run that changes
    // nothing never loses the previous way back.
    if (mode === 'apply' && ready.length) {
      const snapshot = { at: Date.now(), fleetId: state.fleetId, fleetName: state.fleet?.fleet_name ?? null, stations: {} };
      for (const row of ready) snapshot.stations[row.id] = { name: row.name, config: { ...row.now } };
      if (!store.write('snapshot', snapshot)) {
        for (const row of ready) mark(row, 'skip', 'Not applied');
        return toast('The snapshot could not be saved on this computer, so nothing was applied.', 'bad');
      }
    }
    let done = 0;
    for (const row of ready) {
      mark(row, 'busy', 'Saving');
      try {
        await saveEdits(row.now, new Map(row.edits), {
          save: (set) => api('station.config.set', { stationId: row.id }, set, key),
          remove: (keys) => api('station.config.delete', { stationId: row.id }, keys, key),
        });
        mark(row, 'ok', `${plural(row.edits.size, 'change')} saved`);
        done += 1;
      } catch (err) { mark(row, ...outcome(err)); }
    }
    toast(`${verb}: ${done} of ${plural(rows.length, 'station')} done.`, done === rows.length ? 'ok' : 'bad');
  } finally {
    setBusy(false);
  }
  if (mode === 'apply') results.parentElement?.querySelector('.snapshot')?.replaceWith(snapshotCard(results));
}

// ── People ──────────────────────────────────────────────────────────────────────────────
const DURATIONS = [[30, '30 Minutes'], [60, '1 Hour'], [1440, '1 Day'], [10080, '7 Days'], [43200, '30 Days'], [-1, 'Permanent'], ['custom', 'Custom']];

function peopleView() {
  const fleetId = state.fleetId;
  const results = h('div', { class: 'card', 'aria-live': 'polite' }, h('h3', { text: 'Dry run and results' }),
    h('p', { class: 'note', text: 'Dry run lists the names as read. Nothing is sent until you confirm.' }));
  const stale = () => { state.ticket += 1; results.replaceChildren(h('h3', { text: 'Dry run and results' }), h('p', { class: 'note', text: 'Changed since the dry run. Dry run again.' })); };

  const input = h('textarea', { 'aria-label': 'Usernames', rows: 6, placeholder: 'Paste usernames separated by newlines, commas, semicolons or tabs' });
  input.value = state.names;
  const count = h('p', { class: 'note', role: 'status' });
  const counted = () => { count.textContent = `${plural(parseNames(input.value).length, 'name')} (duplicates dropped)`; };
  input.addEventListener('input', () => { state.names = input.value; counted(); stale(); });
  counted();

  const kind = (value, label) => {
    const radio = h('input', { type: 'radio', name: 'people-action', value });
    radio.checked = (prefs.get('action') ?? 'ban') === value;
    radio.addEventListener('change', () => { prefs.set('action', value); show(); stale(); });
    return h('label', { class: 'check' }, radio, label);
  };
  const choices = [kind('ban', 'Ban'), kind('role', 'Give a role')];
  const action = () => (choices[1].querySelector('input').checked ? 'role' : 'ban');

  const reason = h('textarea', { 'aria-label': 'Reason for ban', placeholder: 'Write reason for ban here...' });
  const duration = h('select', { 'aria-label': 'Duration of ban' }, DURATIONS.map(([value, text]) => h('option', { value, text })));
  const minutes = h('input', { type: 'number', min: 1, step: 1, value: 30, 'aria-label': 'Custom duration in minutes' });
  const custom = field('Custom value is in minutes', minutes);
  custom.hidden = true;
  duration.addEventListener('change', () => { custom.hidden = duration.value !== 'custom'; stale(); });
  for (const node of [reason, minutes]) node.addEventListener('input', stale);
  const banPart = h('div', { class: 'grid2' }, field('Reason for ban', reason), h('div', {}, field('Duration of ban', duration), custom));

  const role = h('select', { 'aria-label': 'Role' });
  role.addEventListener('change', stale);
  const rolePart = h('div', {}, loading('Loading roles'));
  const fillRoles = () => {
    state.roles ??= api('roles.list', { fleetId }).then((data) => list(data?.roles), (err) => err);
    const pending = state.roles;
    pending.then((roles) => {
      if (pending !== state.roles) return;
      if (roles instanceof Error) {
        return rolePart.replaceChildren(failure(roles), button('Retry', () => { state.roles = null; rolePart.replaceChildren(loading('Loading roles')); fillRoles(); }));
      }
      role.replaceChildren(...roles.map((r) => h('option', { value: r.role_id, text: r.role_name ?? r.role_id })));
      rolePart.replaceChildren(roles.length ? field('Role to give (no expiry)', role) : h('p', { class: 'note', text: 'This fleet has no roles yet.' }));
    });
  };
  const show = () => {
    banPart.hidden = action() !== 'ban';
    rolePart.hidden = action() !== 'role';
    if (action() === 'role') fillRoles();
  };
  show();

  const dry = button('Dry run', () => {
    const names = parseNames(input.value);
    if (!names.length) return toast('Paste at least one username.', 'bad');
    let job;
    if (action() === 'ban') {
      const amount = Number(duration.value === 'custom' ? minutes.value : duration.value);
      if (!reason.value.trim()) return toast('Write a reason for the ban.', 'bad');
      if (!Number.isInteger(amount) || (amount <= 0 && duration.value !== '-1')) return toast('Enter a positive duration in minutes.', 'bad');
      const label = duration.value === 'custom' ? `${amount} minutes` : duration.selectedOptions[0].textContent;
      job = { title: `Ban, ${label}`, verb: 'Ban', send: (username, key) => api('moderation.banByUsername', { fleetId }, { username, reason: reason.value, duration: amount }, key)
        .then(() => ['ok', 'Banned']), detail: `Reason: ${reason.value.trim()}. Duration: ${label}.` };
    } else {
      if (!role.value) return toast('Pick a role.', 'bad');
      const roleName = role.selectedOptions[0].textContent;
      const roleId = role.value;
      job = { title: `Give ${roleName}`, verb: 'Give role', detail: `Role: ${roleName}, no expiry.`,
        send: async (username, key) => {
          const result = await api('roles.assign', { fleetId }, { username, role_id: roleId, expires_hours: 0 }, key);
          if (result?.user_exists === false) return ['skip', 'No such player'];
          if (result?.success !== true) throw new Error(result?.message ?? 'Role assignment failed.');
          return ['ok', 'Role given'];
        } };
    }
    drawPeople(names.map((name) => ({ name })), job, results);
  }, 'primary');

  return h('fieldset', { class: 'work' },
    card('Usernames', input, count),
    card('Action', h('div', { class: 'row', role: 'radiogroup', 'aria-label': 'Action' }, choices), banPart, rolePart,
      h('div', { class: 'row' }, dry)),
    results);
}

function drawPeople(rows, job, results) {
  job.key = credentialId;
  const body = rows.map((row) => { row.cell = h('td', { text: 'Not sent yet' }); return h('tr', {}, h('td', { text: row.name }), h('td', { text: job.title }), row.cell); });
  const go = button(`${job.verb}: ${plural(rows.length, 'player')}`, () => runPeople(rows, job, go, again), job.verb === 'Ban' ? 'danger' : 'primary');
  const again = button('Retry failed', () => runPeople(rows.filter((row) => row.kind === 'error'), job, go, again));
  again.disabled = true;
  results.replaceChildren(h('h3', { text: 'Dry run' }), h('p', { class: 'note', text: job.detail }),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Username' }), h('th', { text: 'Will' }), h('th', { text: 'Result' }))), h('tbody', {}, body)),
    h('div', { class: 'row' }, go, again));
}

async function runPeople(rows, job, go, again) {
  if (!rows.length) return;
  if (!(await confirmBox(`${job.verb}: ${plural(rows.length, 'player')}?`, `${job.detail} Each name is sent one at a time.`, job.verb, job.verb === 'Ban'))) return;
  // The page may have been redrawn for another key or fleet while the question was open.
  const { key } = job;
  if (!go.isConnected || credentialId !== key) return toast('The page changed while the question was open. Dry run again.', 'bad');
  setBusy(true);
  go.disabled = true; again.disabled = true;
  try {
    for (const row of rows) {
      mark(row, 'busy', 'Sending');
      try { [row.kind, row.text] = await job.send(row.name, key); } catch (err) { [row.kind, row.text] = outcome(err); }
      mark(row, row.kind, row.text);
    }
  } finally {
    setBusy(false);
    again.disabled = !rows.some((row) => row.kind === 'error');
  }
}

// ── Shell ───────────────────────────────────────────────────────────────────────────────
function draw() {
  $('tab-settings').setAttribute('aria-pressed', String(state.tab === 'settings'));
  $('tab-people').setAttribute('aria-pressed', String(state.tab === 'people'));
  $('case').replaceChildren(state.tab === 'settings' ? settingsView() : peopleView());
}

async function loadFleet() {
  const mine = ++state.loading;
  $('case').replaceChildren(loading('Loading fleet'));
  try {
    const fleet = await api('fleet.get', { fleetId: state.fleetId });
    if (mine !== state.loading) return;
    state.fleet = fleet;
  } catch (err) {
    if (mine === state.loading) $('case').replaceChildren(retry(err, loadFleet));
    return;
  }
  const ids = new Set(stations().map((station) => station.station_id));
  state.picked = new Set([...state.picked].filter((id) => ids.has(id)));
  state.roles = null;
  draw();
}

async function start() {
  $('case').replaceChildren(loading('Loading'));
  const keys = await loadKeys();
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = credentialId ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Add an API key to start.' }),
      button('Add an API key', () => manageKeys().catch(report), 'primary')));
  }
  const fleets = await fillFleets($('fleet'));
  if (!fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  state.fleetId = $('fleet').value;
  await loadFleet();
}
const report = (err) => toast(message(err), 'bad');
const begin = () => start().catch((err) => $('case').replaceChildren(retry(err, begin)));

const tab = (name) => () => { if (state.busy) return; state.tab = name; prefs.set('tab', name); draw(); };
$('tab-settings').addEventListener('click', tab('settings'));
$('tab-people').addEventListener('click', tab('people'));
$('fleet').addEventListener('change', () => { state.fleetId = $('fleet').value; state.picked.clear(); loadFleet(); });
$('reload').addEventListener('click', () => loadFleet());
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); begin(); });
watchKeys(() => { if (!state.busy) begin(); });
begin();
