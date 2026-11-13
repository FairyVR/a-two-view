// Terminal: a command line over the API. Reads print as text tables; `raw` prints any GET
// answer as JSON. Writes are not offered here: use classic or the explorer for those.
import { $, ago, api, h, invoke, list, loadKeys, manageKeys, message, openSettings, openableFleets, allFleets, stationState, useKey }
  from './core.js';

let fleets = []; // every public fleet, filled by `fleets`
let fleet = null; // { fleet_id, fleet_name } picked with `use`
const history = [];
let back = 0;

const out = (...nodes) => { $('screen').append(h('div', {}, ...nodes)); $('screen').scrollTop = $('screen').scrollHeight; };
const say = (text, cls) => out(h('span', { class: cls, text }));
const link = (text, command) => h('button', { class: 'link', type: 'button', text, onclick: () => run(command) });
function table(columns, rows) {
  if (!rows.length) return say('(nothing)', 'dim');
  out(h('table', {}, h('thead', {}, h('tr', {}, columns.map((c) => h('th', { text: c })))),
    h('tbody', {}, rows.map((row) => h('tr', {}, row.map((cell) => h('td', {}, typeof cell === 'object' ? cell : String(cell ?? ''))))))));
}
function needFleet() {
  if (fleet) return fleet.fleet_id;
  throw new Error('No fleet picked. Type `fleets`, then `use <name>`.');
}
// Fleet by number from the last `fleets` list, id, or name (case-insensitive prefix).
function findFleet(word) {
  const q = word.toLowerCase();
  return fleets[Number(word) - 1] ?? fleets.find((f) => f.fleet_id === word)
    ?? fleets.find((f) => String(f.fleet_name ?? '').toLowerCase() === q)
    ?? fleets.find((f) => String(f.fleet_name ?? '').toLowerCase().startsWith(q));
}

const COMMANDS = {
  help: ['', 'this list', () => table(['command', 'what it does'],
    Object.entries(COMMANDS).map(([name, [args, text]]) => [link(`${name} ${args}`.trim(), name), text]))],
  fleets: ['[all]', 'fleets this key can open (or every public one)', async ([all]) => {
    say('asking…', 'dim');
    const shown = all === 'all' ? await allFleets() : await openableFleets();
    fleets = shown;
    table(['#', 'fleet', 'stations up', 'players'], shown.map((f, i) => {
      const up = list(f.stations).filter((s) => s.online);
      return [i + 1, link(f.fleet_name ?? f.fleet_id, `use ${i + 1}`), `${up.length}/${list(f.stations).length}`,
        up.reduce((n, s) => n + Number(s.player_count ?? 0), 0)];
    }));
  }],
  use: ['<fleet>', 'pick a fleet by number, name or id', async ([word]) => {
    if (!word) throw new Error('use <fleet>');
    if (!fleets.length) fleets = await allFleets();
    const found = findFleet(word);
    if (!found) throw new Error(`No fleet matches "${word}".`);
    fleet = found;
    $('prompt').textContent = `${fleet.fleet_name ?? fleet.fleet_id}>`;
    say(`using ${fleet.fleet_name ?? fleet.fleet_id}`, 'ok');
  }],
  stations: ['', 'stations of the fleet', async () => {
    const data = await api('fleet.get', { fleetId: needFleet() });
    table(['station', 'state', 'players', 'region', 'version', 'started'], list(data?.stations).map((s) =>
      [link(s.station_name ?? s.station_id, `station ${s.station_id}`), stationState(s)[1], s.player_count ?? 0, s.region, s.version, ago(s.created)]));
  }],
  station: ['<id>', 'one station, and its latest server events', async ([id]) => {
    if (!id) throw new Error('station <id>');
    const s = await api('station.get', { stationId: id });
    table(['field', 'value'], Object.entries(s ?? {}).filter(([, v]) => typeof v !== 'object' || v === null).map(([k, v]) => [k, v]));
    const events = await api('events.station', { stationId: id, page_size: 10 });
    table(['when', 'type'], list(events?.items).map((e) => [ago(e.created ?? e.timestamp), e.event_type]));
  }],
  players: ['[search]', 'players who visited the fleet', async (words) => {
    const query = words.join(' ');
    const data = await api('player.listByFleet', { fleetId: needFleet(), page_size: 25, page: 1, ...(query ? { search_string: query } : {}) });
    table(['player', 'id', 'last login'], list(data?.items).map((p) => [p.username, p.user_id, ago(p.last_login)]));
  }],
  reports: ['[n]', 'latest reports (default 20)', async ([n]) => {
    const data = await api('reports.list', { fleetId: needFleet(), limit: Number(n) || 20 });
    table(['when', 'reported', 'by', 'reason'], list(data?.items)
      .map((r) => [ago(r.created), r.reported_username, r.reporting_username, r.reason]));
  }],
  bans: ['[all]', 'active bans (or every ban)', async ([all]) => {
    const data = await api('moderation.bans', { fleetId: needFleet(), include_revoked: all === 'all', include_expired: all === 'all' });
    table(['player', 'reason', 'expires', 'revoked'], list(data?.bans)
      .map((b) => [b.username ?? b.user_id, b.reason, b.expiration ? ago(b.expiration) : 'never', b.revoked ? 'yes' : '']));
  }],
  events: ['[past]', 'scheduled fleet events', async ([past]) => {
    const data = await api('fleetEvents.list', { fleetId: needFleet(), get_past_events: past === 'past', limit: 25 });
    table(['starts', 'title', 'minutes'], list(data?.events).map((e) => [ago(e.start_time), e.title, e.duration]));
  }],
  log: ['[type]', 'fleet server events, newest first', async ([type]) => {
    const data = await api('events.fleet', { fleetId: needFleet(), page_size: 25, ...(type ? { event_type: type } : {}) });
    table(['when', 'type', 'station'], list(data?.items).map((e) => [ago(e.created ?? e.timestamp), e.event_type, e.station_id]));
  }],
  roles: ['', 'roles of the fleet', async () => {
    const data = await api('roles.list', { fleetId: needFleet() });
    const rows = Array.isArray(data) ? data : list(data?.roles ?? data?.items);
    table(['role', 'id'], rows.map((r) => [r.role_name ?? r.name, r.role_id ?? r.id]));
  }],
  raw: ['<endpoint> [k=v ...]', 'print any GET answer as JSON; fleetId is filled in', async ([id, ...pairs]) => {
    if (!id) throw new Error('raw <endpoint id> [name=value ...]; `endpoints` lists them');
    const endpoint = (await invoke('registry_list')).find((e) => e.id === id);
    if (!endpoint) throw new Error(`Unknown endpoint ${id}.`);
    if (endpoint.method !== 'GET') throw new Error('raw only reads. Use the explorer UI for writes.');
    const params = Object.fromEntries(pairs.map((pair) => pair.split('=')).map(([k, ...v]) => [k, v.join('=')]));
    if (fleet && endpoint.params?.some((p) => p.name === 'fleetId') && !params.fleetId) params.fleetId = fleet.fleet_id;
    say(JSON.stringify(await api(id, params), null, 2));
  }],
  endpoints: ['[filter]', 'GET endpoints for `raw`', async ([word = '']) => {
    const rows = (await invoke('registry_list')).filter((e) => e.method === 'GET' && e.id.includes(word));
    table(['id', 'params'], rows.map((e) => [e.id, list(e.params).map((p) => p.name).join(' ')]));
  }],
  keys: ['[n]', 'list keys, or switch to key n', async ([n]) => {
    const keys = await loadKeys();
    if (n) {
      const key = keys[Number(n) - 1];
      if (!key) throw new Error('No such key.');
      useKey(key.id);
      say(`using key ${key.label}`, 'ok');
    }
    table(['#', 'key'], keys.map((k, i) => [i + 1, k.label]));
  }],
  addkey: ['', 'open the app’s key window', () => manageKeys()],
  settings: ['', 'open settings (switch UI, dashboard, options)', () => openSettings()],
  clear: ['', 'clear the screen', () => $('screen').replaceChildren()],
};

async function run(line) {
  const [name, ...args] = line.trim().split(/\s+/);
  if (!name) return;
  out(h('span', { class: 'cmd', text: line.trim() }));
  history.push(line.trim());
  back = history.length;
  const command = COMMANDS[name.toLowerCase()];
  if (!command) return say(`unknown command "${name}". Type help.`, 'bad');
  try { await command[2](args); } catch (err) {
    say(message(err), err.refused ? 'warn' : 'bad');
  }
}

$('line').addEventListener('submit', (event) => {
  event.preventDefault();
  const line = $('input').value;
  $('input').value = '';
  run(line);
});
$('input').addEventListener('keydown', (event) => {
  if (event.key === 'ArrowUp' && back > 0) { back -= 1; $('input').value = history[back]; event.preventDefault(); }
  if (event.key === 'ArrowDown') { back = Math.min(history.length, back + 1); $('input').value = history[back] ?? ''; event.preventDefault(); }
  if (event.key === 'Tab') {
    // Complete a command name.
    const word = $('input').value;
    const matches = Object.keys(COMMANDS).filter((c) => c.startsWith(word));
    if (word && !word.includes(' ') && matches.length === 1) $('input').value = `${matches[0]} `;
    else if (matches.length > 1) say(matches.join('  '), 'dim');
    event.preventDefault();
  }
  if (event.key === 'l' && event.ctrlKey) { $('screen').replaceChildren(); event.preventDefault(); }
});
document.addEventListener('click', (event) => { if (!event.target.closest('button, table, a') && !getSelection().toString()) $('input').focus(); });

(async () => {
  say('A-Two-View terminal. Type help, or fleets to start.', 'dim');
  const keys = await loadKeys();
  if (!keys.length) say('No API key yet: type addkey.', 'warn');
})().catch((err) => say(message(err), 'bad'));
