// Station Control: run a fleet's stations and their settings. Config writes follow the API's
// rules (AGENTS.md): a flat map of dotted keys, string values, changed keys only; removed
// keys go to the delete endpoint as an array. Restart is hidden unless the additional
// options are on, as the app requires.
import { $, act, additionalOptions, ago, api, card, confirmBox, credentialId, failure, field, fillFleets, h, list, loadKeys, loading, manageKeys, message, openSettings, prefs, stationState, toast, useKey, watchKeys }
  from './core.js';
import { configStrings, restartValue, saveEdits } from './config.js';

const ANNOUNCEMENT = 'config.stationConfig.StationAnnouncement';
const RESET = 'config.manualResetTrigger'; // setting it restarts the station: an additional option
const SPACES = [
  ['Circuit Lounge', 'config.gateKeeperVolumes.circuitLoungeLocked'],
  ['Driftplex', 'config.gateKeeperVolumes.driftplexLocked'],
  ['Fieldhouse', 'config.gateKeeperVolumes.complexLocked'],
  ["Dave's Office", 'config.gateKeeperVolumes.officeLocked'],
];
// `ticket` changes whenever the view, fleet or key changes; `fleetLoad` and `starts` likewise
// for the fleet read and start-up. Older answers are dropped.
const state = { fleetId: null, fleet: null, selected: null, options: false, ticket: 0, fleetLoad: 0, starts: 0 };
const text = (value) => (value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value));
const pretty = (key) => key.split('.').at(-1).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());

// The latest netvars event lists every setting the game knows, with defaults:
// "config.<path>" → default, where a leaf is a value or { value, minValue, maxValue }.
async function knownSettings(endpointId, params, key) {
  const data = await api(endpointId, { ...params, event_type: 'netvars', page_size: 1 }, undefined, key);
  const item = list(data?.items).find((event) => !event?.event_type || event.event_type === 'netvars');
  if (!item) return {};
  const parsed = typeof item.event_data === 'string' ? JSON.parse(item.event_data) : item.event_data;
  const out = {};
  const walk = (value, name) => {
    for (const [key, leaf] of Object.entries(value ?? {})) {
      const path = `${name}.${key}`;
      const ranged = leaf && typeof leaf === 'object' && Object.hasOwn(leaf, 'value');
      if (leaf && typeof leaf === 'object' && !Array.isArray(leaf) && !ranged) walk(leaf, path);
      else out[path] = ranged ? { def: leaf.value, min: leaf.minValue, max: leaf.maxValue } : { def: leaf };
    }
  };
  walk(parsed?.config, 'config');
  return out;
}

// ── Left list ───────────────────────────────────────────────────────────────────────────
function drawQueue() {
  const stations = list(state.fleet?.stations).sort((a, b) => Number(!!b.online) - Number(!!a.online)
    || String(a.station_name ?? '').localeCompare(String(b.station_name ?? '')));
  const item = (target, label, note, dot) => h('li', {}, h('button', {
    type: 'button', 'aria-current': String(state.selected === target), onclick: () => open(target),
  }, h('strong', {}, dot && h('i', { class: `dot ${dot}` }), label), h('small', { text: note })));
  $('queue').replaceChildren(item('fleet', 'Fleet settings', 'Applies to every station'),
    ...stations.map((s) => item(s.station_id, s.station_name ?? s.station_id, `${s.player_count ?? 0} players · ${stationState(s)[1]}`, stationState(s)[0])));
}

// ── The settings editor (station or fleet) ──────────────────────────────────────────────
// `current` is a flat map of strings (configStrings); `known` the netvars defaults. Edits are staged
// in `edits` (key → new string, or null to remove the override) until Save.
function settingsEditor({ current, known, save, remove, onSaved }) {
  const edits = new Map();
  state.unsaved = () => edits.size; // so leaving this view can warn first
  const value = (key) => (edits.has(key) ? edits.get(key) : current[key]);
  const overridden = (key) => value(key) != null;
  const savebar = h('div', { class: 'savebar', hidden: true });
  const listNode = h('div', { class: 'settings' });
  const search = h('input', { type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings' });
  const onlyChanged = h('input', { type: 'checkbox' });

  function stage(key, next) {
    const before = current[key] ?? null;
    if (next === before) edits.delete(key); else edits.set(key, next);
    drawSavebar();
    quick.refresh();
  }
  function input(key) {
    const info = known[key] ?? {};
    const kind = typeof info.def === 'boolean' || ['true', 'false'].includes(value(key)) ? 'boolean'
      : typeof info.def === 'number' ? 'number' : 'text';
    const shown = value(key) ?? text(info.def);
    if (kind === 'boolean') {
      const box = h('input', { type: 'checkbox', 'aria-label': key });
      box.checked = shown === 'true';
      box.addEventListener('change', () => { stage(key, String(box.checked)); row(key, true); });
      return h('label', { class: 'toggle' }, box, h('span', { class: 'muted', text: box.checked ? 'On' : 'Off' }));
    }
    const box = h('input', { type: kind === 'number' ? 'number' : 'text', step: kind === 'number' ? 'any' : null,
      min: info.min ?? null, max: info.max ?? null, 'aria-label': key });
    box.value = shown;
    box.addEventListener('change', () => { stage(key, box.value); row(key, true); });
    return box;
  }
  const rows = new Map();
  function row(key, replace = false) {
    const info = known[key];
    const node = h('div', { class: `setting ${edits.has(key) ? 'changed' : ''} ${overridden(key) ? 'overridden' : ''}` },
      h('div', { class: 'name' }, h('span', { text: pretty(key) }),
        h('small', { text: info ? `${key} · default ${text(info.def)}${info.min != null ? ` (${info.min} to ${info.max})` : ''}` : `${key} · not in the game's list` })),
      input(key),
      overridden(key) ? h('button', { type: 'button', text: 'Reset', title: 'Remove this override and use the default',
        onclick: () => { stage(key, null); row(key, true); } }) : h('span'));
    if (replace && rows.get(key)?.isConnected) rows.get(key).replaceWith(node);
    rows.set(key, node);
    return node;
  }
  function drawList() {
    const q = search.value.trim().toLowerCase();
    const keys = [...new Set([...Object.keys(known), ...Object.keys(current), ...edits.keys()])].sort()
      .filter((key) => (state.options || key !== RESET) && (!q || key.toLowerCase().includes(q) || pretty(key).toLowerCase().includes(q))
        && (!onlyChanged.checked || overridden(key) || edits.has(key)));
    listNode.replaceChildren(...(keys.length ? keys.slice(0, 300).map((key) => row(key))
      : [h('p', { class: 'muted', text: 'No settings match.' })]),
    ...(keys.length > 300 ? [h('p', { class: 'muted', text: `Showing 300 of ${keys.length}. Search to narrow it down.` })] : []));
  }
  function drawSavebar() {
    savebar.hidden = !edits.size;
    const saveButton = h('button', { type: 'button', class: 'primary', text: 'Save' });
    saveButton.addEventListener('click', async () => {
      editor.disabled = true; // no edits while saving, so none can be lost to the reload after
      const ok = await act(saveButton, () => saveEdits(current, edits, { save, remove }),
        `Saved ${edits.size} change${edits.size === 1 ? '' : 's'}.`);
      editor.disabled = false;
      if (ok) return onSaved();
      drawSavebar(); drawList(); quick.refresh(); // what did save is now the baseline
    });
    savebar.replaceChildren(h('strong', { text: `${edits.size} unsaved change${edits.size === 1 ? '' : 's'}` }),
      h('span', { class: 'grow' }), h('button', { type: 'button', text: 'Discard', onclick: () => { edits.clear(); drawSavebar(); drawList(); quick.refresh(); } }), saveButton);
  }

  // Quick controls stage into the same edits.
  const announcement = h('textarea', { 'aria-label': 'Station announcement', placeholder: 'Shown to players in the station' });
  const locks = SPACES.map(([label, key]) => {
    const box = h('input', { type: 'checkbox' });
    box.addEventListener('change', () => { stage(key, String(box.checked)); drawList(); });
    return [key, box, h('label', {}, box, `${label} locked`)];
  });
  announcement.addEventListener('change', () => { stage(ANNOUNCEMENT, announcement.value); drawList(); });
  const quick = {
    refresh() {
      announcement.value = value(ANNOUNCEMENT) ?? text(known[ANNOUNCEMENT]?.def);
      for (const [key, box] of locks) box.checked = (value(key) ?? text(known[key]?.def)) === 'true';
    },
  };
  quick.refresh();

  const customKey = h('input', { placeholder: 'config.some.key', 'aria-label': 'New setting key' });
  const customValue = h('input', { placeholder: 'value', 'aria-label': 'New setting value' });
  const addCustom = h('button', { type: 'button', text: 'Add', onclick: () => {
    const key = customKey.value.trim();
    if (!key) return toast('Enter a key.', 'bad');
    if (key === RESET && !state.options) return toast('That key restarts the station: turn on the additional options in Settings first.', 'bad');
    stage(key, customValue.value);
    customKey.value = ''; customValue.value = '';
    drawList();
  } });

  search.addEventListener('input', drawList);
  onlyChanged.addEventListener('change', drawList);
  drawList();
  const editor = h('fieldset', { class: 'editor' },
    card('Quick controls', field('Announcement', announcement), h('div', { class: 'locks' }, locks.map(([, , label]) => label))),
    card(`Settings (${Object.keys(current).length} overridden)`,
      !Object.keys(known).length && h('p', { class: 'muted', text: "The game has not reported its settings list here yet (it does once a station has run), so only overridden settings are shown." }),
      h('div', { class: 'tools' }, search, h('label', { class: 'check' }, onlyChanged, 'Only overridden')),
      listNode,
      h('h3', { text: 'Add a setting by key' }), h('div', { class: 'custom' }, customKey, customValue, addCustom)),
    savebar);
  return editor;
}

// ── Views ───────────────────────────────────────────────────────────────────────────────
async function stationView(stationId) {
  const mine = state.ticket;
  const key = credentialId;
  $('case').replaceChildren(loading('Loading station'));
  const [station, current, known] = await Promise.all([
    api('station.get', { stationId }, undefined, key),
    api('station.config.get', { stationId, include_fleet_config: false, include_event_config: false }, undefined, key).catch((err) => err),
    knownSettings('events.station', { stationId }, key).catch(() => ({})),
  ]);
  if (mine !== state.ticket) return;
  const strings = current instanceof Error ? null : configStrings(current);
  const [kind, label] = stationState(station ?? {});
  const restart = state.options ? h('button', { type: 'button', class: 'danger', text: 'Restart station' }) : null;
  restart?.addEventListener('click', async () => {
    if (!(await confirmBox('Restart this station?', 'This crashes the server. It only comes back if autorestart is on. Players are disconnected.', 'Restart'))) return;
    // The official dashboard restarts a station by setting this key to a new random number.
    const value = restartValue(strings?.[RESET]);
    if (await act(restart, () => api('station.config.set', { stationId }, { [RESET]: value }, key), 'Restart sent.') && strings) strings[RESET] = value;
  });
  const stat = (value, name) => h('div', { class: 'stat' }, h('strong', { text: String(value ?? '–') }), h('span', { text: name }));
  $('case').replaceChildren(
    h('div', { class: 'title' }, h('h1', { text: station?.station_name ?? stationId }), h('span', {}, h('i', { class: `dot ${kind}` }), label)),
    card('Status', h('div', { class: 'stats' }, stat(station?.player_count ?? 0, 'players'), stat(station?.version, 'version'),
      stat(station?.region, 'region'), stat(ago(station?.created), 'started'), stat(ago(station?.last_event), 'last event')),
    h('div', { class: 'row' }, restart || h('span', { class: 'muted', text: 'Restart is available when the additional options are on (Settings).' }))),
    current instanceof Error ? card('Settings', failure(current)) : settingsEditor({
      current: strings, known,
      save: (set) => api('station.config.set', { stationId }, set, key),
      remove: (keys) => api('station.config.delete', { stationId }, keys, key),
      onSaved: () => { if (mine === state.ticket) open(stationId); }, // only if this view, fleet and key are still on screen
    }),
  );
}

async function fleetView() {
  const mine = state.ticket;
  const fleetId = state.fleetId;
  const key = credentialId;
  $('case').replaceChildren(loading('Loading fleet settings'));
  const [current, known] = await Promise.all([
    api('fleet.config.get', { fleetId }, undefined, key).catch((err) => err),
    knownSettings('events.fleet', { fleetId }, key).catch(() => ({})),
  ]);
  if (mine !== state.ticket) return;
  $('case').replaceChildren(
    h('div', { class: 'title' }, h('h1', { text: `${state.fleet?.fleet_name ?? fleetId}: fleet settings` }),
      h('span', { class: 'muted', text: 'Every station uses these unless it overrides them.' })),
    current instanceof Error ? card('Settings', failure(current)) : settingsEditor({
      current: configStrings(current), known,
      save: (set) => api('fleet.config.set', { fleetId }, set, key),
      remove: (keys) => api('fleet.config.delete', { fleetId }, keys, key),
      onSaved: () => { if (mine === state.ticket) open('fleet'); },
    }),
  );
}

async function open(target) {
  const before = state.ticket;
  if (state.unsaved?.() && !(await confirmBox('Discard unsaved changes?', 'Your edits here have not been saved.', 'Discard'))) return;
  if (before !== state.ticket) return; // the fleet or key changed while the question was open
  state.unsaved = null;
  state.selected = target;
  const mine = ++state.ticket;
  drawQueue();
  (target === 'fleet' ? fleetView() : stationView(target)).catch((err) => { if (mine === state.ticket) $('case').replaceChildren(failure(err)); });
}

async function loadFleet() {
  const mine = ++state.fleetLoad;
  $('queue').replaceChildren(h('li', {}, loading('Loading fleet')));
  const fleet = await api('fleet.get', { fleetId: state.fleetId }, undefined, credentialId)
    .catch((err) => { if (mine === state.fleetLoad) throw err; });
  if (mine !== state.fleetLoad) return;
  state.fleet = fleet;
  drawQueue();
  const keep = state.selected && (state.selected === 'fleet' || list(state.fleet?.stations).some((s) => s.station_id === state.selected));
  open(keep ? state.selected : list(state.fleet?.stations).find((s) => s.online)?.station_id ?? 'fleet');
}

async function start(mine) {
  const keys = await loadKeys();
  if (mine !== state.starts) return;
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = keys.find((key) => key.id === prefs.get('credential'))?.id ?? keys[0]?.id ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Add an API key to start.' }),
      h('button', { type: 'button', class: 'primary', text: 'Add an API key', onclick: () => manageKeys().catch(report) })));
  }
  $('case').replaceChildren(loading('Loading fleets'));
  state.options = await additionalOptions();
  const pick = h('select'); // filled off screen, so an older start can't replace a newer one's fleets
  const fleets = await fillFleets(pick);
  if (mine !== state.starts) return;
  $('fleet').replaceChildren(...pick.children);
  $('fleet').value = pick.value;
  $('fleet').onchange = pick.onchange;
  if (!fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  state.fleetId = $('fleet').value;
  await loadFleet();
}
const report = (err) => toast(message(err), 'bad');
// Drops the view and list at once, so nothing on screen can act on the old fleet or key.
function clearScreen() {
  Object.assign(state, { unsaved: null, selected: null, fleet: null });
  state.ticket += 1;
  state.fleetLoad += 1;
  $('queue').replaceChildren();
  $('case').replaceChildren();
}
// (Re)starts for the current key. A failure stays on screen with Retry; an older start is dropped.
function begin() {
  const mine = ++state.starts;
  clearScreen();
  start(mine).catch((err) => {
    if (mine === state.starts) $('case').replaceChildren(failure(err), h('button', { type: 'button', text: 'Retry', onclick: begin }));
  });
}

$('fleet').addEventListener('change', async () => {
  if (state.unsaved?.() && !(await confirmBox('Discard unsaved changes?', 'Your edits here have not been saved.', 'Discard'))) {
    $('fleet').value = state.fleetId; // stay on the fleet whose edits are on screen
    prefs.set('fleet', state.fleetId);
    return;
  }
  state.fleetId = $('fleet').value;
  clearScreen();
  loadFleet().catch(report);
});
$('reload').addEventListener('click', () => loadFleet().catch(report));
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); begin(); });
watchKeys(begin);
begin();
