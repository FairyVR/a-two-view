// Wallboard: one screen, every fleet, refreshed on a timer. Read-only on purpose: it is meant
// to sit on a TV or a second monitor where nobody is clicking.
import { $, allFleets, failure, h, list, loadKeys, loading as loadingBar, manageKeys, message, openSettings, openableFleets, prefs, stationState, useKey, watchKeys }
  from './core.js';

const EVERY_MS = 30_000;
const ACCESS_MS = 5 * 60_000; // how long to trust which fleets this key can open
let nextAt = 0;
let loading = false;
let timer = null;

function tile(station) {
  const [state, label] = stationState(station);
  return h('li', { class: `tile ${state}`, title: label },
    h('span', { class: 'name', text: station.station_name ?? station.station_id ?? '' }),
    h('span', { class: 'count', text: String(Number(station.player_count ?? 0)) }),
    h('span', { class: 'meta', text: `${label} · ${station.region ?? ''}` }));
}

function fleetBlock(fleet) {
  const stations = list(fleet.stations).sort((a, b) =>
    Number(!!b.online) - Number(!!a.online) || Number(b.player_count ?? 0) - Number(a.player_count ?? 0));
  const players = stations.reduce((sum, s) => sum + (s.online ? Number(s.player_count ?? 0) : 0), 0);
  return h('section', { class: 'fleet' },
    h('h2', {}, h('span', { text: fleet.fleet_name ?? fleet.fleet_id }), h('small', { text: `${players} online` })),
    stations.length ? h('ul', { class: 'tiles' }, stations.map(tile)) : h('p', { class: 'muted', text: 'No stations' }));
}

async function load() {
  if (loading) return;
  loading = true;
  $('next').textContent = 'Refreshing…';
  try {
    const fleets = $('all').checked ? await allFleets() : await openableFleets(ACCESS_MS);
    const stations = fleets.flatMap((fleet) => list(fleet.stations));
    const up = stations.filter((s) => s.online);
    $('players').textContent = up.reduce((sum, s) => sum + Number(s.player_count ?? 0), 0).toLocaleString();
    $('stations').textContent = `${up.length}/${stations.length}`;
    $('fleets').textContent = String(fleets.length);
    // Busiest fleets first.
    const busy = (fleet) => list(fleet.stations).reduce((sum, s) => sum + (s.online ? Number(s.player_count ?? 0) : 0), 0);
    $('board').replaceChildren(...(fleets.length ? fleets.sort((a, b) => busy(b) - busy(a)).map(fleetBlock)
      : [h('p', { class: 'empty', text: 'No fleets to show. Tick "All public fleets" or add a key in Settings.' })]));
  } catch (err) {
    $('board').replaceChildren(h('p', { class: 'error', role: 'alert', text: message(err) }));
  } finally {
    loading = false;
    nextAt = Date.now() + EVERY_MS;
  }
}

function tick() {
  $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (loading) return;
  const left = Math.max(0, Math.ceil((nextAt - Date.now()) / 1000));
  $('next').textContent = `Next refresh in ${left}s`;
  if (left === 0) load();
}

async function start() {
  $('board').replaceChildren(loadingBar('Loading fleets'));
  const keys = await loadKeys();
  if (!keys.length) {
    $('board').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'No API key yet.' }),
      h('button', { type: 'button', text: 'Add an API key', onclick: () => manageKeys().catch(alertText) })));
    return;
  }
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = keys.find((key) => key.id === prefs.get('credential'))?.id ?? keys[0].id;
  select.hidden = keys.length < 2;
  await load();
  timer ??= setInterval(tick, 1000);
  tick();
}

$('settings').addEventListener('click', () => openSettings().catch((err) => alertText(err)));
$('refresh').addEventListener('click', load);
$('all').checked = prefs.get('all') === '1';
$('all').addEventListener('change', () => { prefs.set('all', $('all').checked ? '1' : '0'); load(); });
$('credential').addEventListener('change', (event) => { useKey(event.target.value); load(); });
const alertText = (err) => $('board').prepend(h('p', { class: 'error', role: 'alert', text: message(err) }));
const startFailed = (err) => $('board').replaceChildren(failure(err),
  h('button', { type: 'button', text: 'Retry', onclick: () => start().catch(startFailed) }));
watchKeys(() => start().catch(startFailed));
start().catch(startFailed);
