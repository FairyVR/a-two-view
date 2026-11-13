// Station Control: run a fleet's stations and their settings. Config writes follow the API's
// rules (AGENTS.md): a flat map of dotted keys, string values, changed keys only; removed
// keys go to the delete endpoint as an array. Restart is hidden unless the additional
// options are on, as the app requires.
import { $, act, additionalOptions, ago, api, confirmBox, fillFleets, h, list, loadKeys, manageKeys, message, openSettings, prefs, stationState, toast, useKey }
  from './core.js';

const ANNOUNCEMENT = 'config.stationConfig.StationAnnouncement';
const SPACES = [
  ['Circuit Lounge', 'config.gateKeeperVolumes.circuitLoungeLocked'],
  ['Driftplex', 'config.gateKeeperVolumes.driftplexLocked'],
  ['Fieldhouse', 'config.gateKeeperVolumes.complexLocked'],
  ["Dave's Office", 'config.gateKeeperVolumes.officeLocked'],
];
const state = { fleetId: null, fleet: null, selected: null, options: false, ticket: 0 };
const loading = (label) => h('progress', { 'aria-label': label });
const failure = (err) => h('p', { class: 'error', role: 'alert', text: err?.refused ? 'This key is not allowed to read this.' : message(err) });
const card = (title, ...children) => h('section', { class: 'card' }, title && h('h3', { text: title }), ...children);
const field = (label, input) => h('label', { class: 'field' }, label, input);
const text = (value) => (value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value));
const pretty = (key) => key.split('.').at(-1).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());

// The latest netvars event lists every setting the game knows, with defaults:
// "config.<path>" → default, where a leaf is a value or { value, minValue, maxValue }.
async function knownSettings(endpointId, params) {
  const data = await api(endpointId, { ...params, event_type: 'netvars', page_size: 1 });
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
// `current` is the API's flat map of strings; `known` the netvars defaults. Edits are staged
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
      .filter((key) => (!q || key.toLowerCase().includes(q) || pretty(key).toLowerCase().includes(q))
        && (!onlyChanged.checked || overridden(key) || edits.has(key)));
    listNode.replaceChildren(...(keys.length ? keys.slice(0, 300).map((key) => row(key))
      : [h('p', { class: 'muted', text: 'No settings match.' })]),
    ...(keys.length > 300 ? [h('p', { class: 'muted', text: `Showing 300 of ${keys.length}. Search to narrow it down.` })] : []));
  }
  function drawSavebar() {
    savebar.hidden = !edits.size;
    const saveButton = h('button', { type: 'button', class: 'primary', text: 'Save' });
    saveButton.addEventListener('click', async () => {
      const set = Object.fromEntries([...edits].filter(([, v]) => v != null));
      const gone = [...edits].filter(([, v]) => v == null).map(([k]) => k).filter((k) => current[k] != null);
      const ok = await act(saveButton, async () => {
        if (Object.keys(set).length) await save(set);
        if (gone.length) await remove(gone);
      }, `Saved ${edits.size} change${edits.size === 1 ? '' : 's'}.`);
      if (ok) onSaved();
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
    stage(key, customValue.value);
    customKey.value = ''; customValue.value = '';
    drawList();
  } });

  search.addEventListener('input', drawList);
  onlyChanged.addEventListener('change', drawList);
  drawList();
  return [
    card('Quick controls', field('Announcement', announcement), h('div', { class: 'locks' }, locks.map(([, , label]) => label))),
    card(`Settings (${Object.keys(current).length} overridden)`,
      !Object.keys(known).length && h('p', { class: 'muted', text: "The game has not reported its settings list here yet (it does once a station has run), so only overridden settings are shown." }),
      h('div', { class: 'tools' }, search, h('label', { class: 'check' }, onlyChanged, 'Only overridden')),
      listNode,
      h('h3', { text: 'Add a setting by key' }), h('div', { class: 'custom' }, customKey, customValue, addCustom)),
    savebar,
  ];
}

// ── Views ───────────────────────────────────────────────────────────────────────────────
async function stationView(stationId) {
  const mine = state.ticket;
  $('case').replaceChildren(loading('Loading station'));
  const [station, current, known] = await Promise.all([
    api('station.get', { stationId }),
    api('station.config.get', { stationId, include_fleet_config: false, include_event_config: false }).catch((err) => err),
    knownSettings('events.station', { stationId }).catch(() => ({})),
  ]);
  if (mine !== state.ticket) return;
  const [kind, label] = stationState(station ?? {});
  const restart = state.options ? h('button', { type: 'button', class: 'danger', text: 'Restart station' }) : null;
  restart?.addEventListener('click', async () => {
    if (!(await confirmBox('Restart this station?', 'This crashes the server. It only comes back if autorestart is on. Players are disconnected.', 'Restart'))) return;
    // The official dashboard restarts a station by setting this key to a new random number.
    await act(restart, () => api('station.config.set', { stationId }, { 'config.manualResetTrigger': String(1 + Math.floor(Math.random() * 1000)) }), 'Restart sent.');
  });
  const stat = (value, name) => h('div', { class: 'stat' }, h('strong', { text: String(value ?? '–') }), h('span', { text: name }));
  $('case').replaceChildren(
    h('div', { class: 'title' }, h('h1', { text: station?.station_name ?? stationId }), h('span', {}, h('i', { class: `dot ${kind}` }), label)),
    card('Status', h('div', { class: 'stats' }, stat(station?.player_count ?? 0, 'players'), stat(station?.version, 'version'),
      stat(station?.region, 'region'), stat(ago(station?.created), 'started'), stat(ago(station?.last_event), 'last event')),
    h('div', { class: 'row' }, restart || h('span', { class: 'muted', text: 'Restart is available when the additional options are on (Settings).' }))),
    ...(current instanceof Error ? [card('Settings', failure(current))] : settingsEditor({
      current: current && typeof current === 'object' ? current : {}, known,
      save: (set) => api('station.config.set', { stationId }, set),
      remove: (keys) => api('station.config.delete', { stationId }, keys),
      onSaved: () => { state.ticket += 1; stationView(stationId); },
    })),
  );
}

async function fleetView() {
  const mine = state.ticket;
  const fleetId = state.fleetId;
  $('case').replaceChildren(loading('Loading fleet settings'));
  const [current, known] = await Promise.all([
    api('fleet.config.get', { fleetId }).catch((err) => err),
    knownSettings('events.fleet', { fleetId }).catch(() => ({})),
  ]);
  if (mine !== state.ticket) return;
  $('case').replaceChildren(
    h('div', { class: 'title' }, h('h1', { text: `${state.fleet?.fleet_name ?? fleetId}: fleet settings` }),
      h('span', { class: 'muted', text: 'Every station uses these unless it overrides them.' })),
    ...(current instanceof Error ? [card('Settings', failure(current))] : settingsEditor({
      current: current && typeof current === 'object' ? current : {}, known,
      save: (set) => api('fleet.config.set', { fleetId }, set),
      remove: (keys) => api('fleet.config.delete', { fleetId }, keys),
      onSaved: () => { state.ticket += 1; fleetView(); },
    })),
  );
}

async function open(target) {
  if (state.unsaved?.() && !(await confirmBox('Discard unsaved changes?', 'Your edits here have not been saved.', 'Discard'))) return;
  state.unsaved = null;
  state.selected = target;
  state.ticket += 1;
  drawQueue();
  (target === 'fleet' ? fleetView() : stationView(target)).catch((err) => $('case').replaceChildren(failure(err)));
}

async function loadFleet() {
  $('queue').replaceChildren(h('li', {}, loading('Loading fleet')));
  state.fleet = await api('fleet.get', { fleetId: state.fleetId });
  drawQueue();
  const keep = state.selected && (state.selected === 'fleet' || list(state.fleet?.stations).some((s) => s.station_id === state.selected));
  open(keep ? state.selected : list(state.fleet?.stations).find((s) => s.online)?.station_id ?? 'fleet');
}

async function start() {
  const keys = await loadKeys();
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = keys.find((key) => key.id === prefs.get('credential'))?.id ?? keys[0]?.id ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Add an API key to start.' }),
      h('button', { type: 'button', class: 'primary', text: 'Add an API key', onclick: () => manageKeys().then(start) })));
  }
  state.options = await additionalOptions();
  const fleets = await fillFleets($('fleet'));
  if (!fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  state.fleetId = $('fleet').value;
  await loadFleet();
}
const report = (err) => toast(message(err), 'bad');

$('fleet').addEventListener('change', () => { state.fleetId = $('fleet').value; state.selected = null; loadFleet().catch(report); });
$('reload').addEventListener('click', () => loadFleet().catch(report));
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); start().catch(report); });
start().catch(report);
