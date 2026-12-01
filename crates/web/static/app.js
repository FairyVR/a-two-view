const search = document.querySelector('#search');
const status = document.querySelector('#status');
const results = document.querySelector('#results');
const tools = document.querySelector('#tools');
const query = new URLSearchParams(location.search);
tools.open = query.has('tools') || query.has('settings');
document.querySelector('#data').hidden = !query.has('data');
document.querySelector('#setup').hidden = !query.has('setup');

const invoke = window.__TAURI__.core.invoke;
if (query.has('settings')) {
  document.querySelector('#additional-options').hidden = false;
  search.removeAttribute('autofocus');
  const optionsStatus = document.querySelector('#additional-options-status');
  invoke('web_settings').then(({ additionalOptions }) => {
    optionsStatus.textContent = additionalOptions ? 'Enabled on this server.' : 'Disabled on this server.';
    document.querySelector('#additional-options-help').hidden = additionalOptions;
  }, () => {
    optionsStatus.textContent = 'Could not read Additional options from this server.';
  });
}
const list = (data) => Array.isArray(data) ? data : data?.items ?? [];
const encode = (value) => encodeURIComponent(value);
let fleets = [];
let indexState = 'Loading fleets and stations…';
let timer;
let playerController;

async function api(endpointId, params, signal) {
  const result = await invoke('endpoint_call', { endpointId, params }, signal);
  if (result.ok) return result.data;
  throw new Error(`Orion Drift returned HTTP ${result.status}.`);
}

function row(name, context, links, existing) {
  const key = JSON.stringify([name, context, links]);
  const previous = existing.get(key);
  if (previous) {
    existing.delete(key);
    return previous;
  }
  const li = document.createElement('li');
  li.dataset.key = key;
  const details = document.createElement('details');
  const title = document.createElement('summary');
  title.append(name);
  const label = document.createElement('small');
  label.textContent = context;
  title.append(label);
  const nav = document.createElement('nav');
  for (const [text, href] of links) {
    const a = document.createElement('a');
    a.textContent = text;
    a.href = href;
    nav.append(a);
  }
  details.append(title, nav);
  li.append(details);
  return li;
}

function render(term, players = [], playerState = '') {
  const matches = (name, id) => [name, id].some((value) => String(value ?? '').toLowerCase().includes(term));
  const rows = [];
  const existing = new Map(Array.from(results.children, (node) => [node.dataset.key, node]));
  for (const fleet of fleets) {
    if (!fleet.fleet_id) continue;
    const base = `/classic/index.html#/fleets/${encode(fleet.fleet_id)}`;
    if (matches(fleet.fleet_name, fleet.fleet_id)) {
      rows.push(row(fleet.fleet_name || fleet.fleet_id, 'Fleet', [
        ['Overview', base], ['Stations', `${base}/stations`], ['People', `${base}/players`],
      ], existing));
    }
    if (!term) continue;
    for (const station of list(fleet.stations)) {
      if (!station.station_id || !matches(station.station_name, station.station_id)) continue;
      const context = [fleet.fleet_name, station.online ? 'Online' : 'Offline', station.player_count == null ? '' : `${station.player_count} players`];
      rows.push(row(station.station_name || station.station_id, context.filter(Boolean).join(' · '), [
        ['Station details', `${base}/stations/${encode(station.station_id)}`],
        ['Station controls', '/stationcontrol/index.html'],
      ], existing));
    }
  }
  for (const player of players) {
    const name = typeof player === 'string' ? player : player?.display_name || player?.username || player?.user_id;
    if (!name) continue;
    rows.push(row(String(name), player.user_id ? `Player · ${player.user_id}` : 'Player', [
      ...fleets.filter((fleet) => fleet.fleet_id).map((fleet) => {
        const base = `#/fleets/${encode(fleet.fleet_id)}/players`;
        const href = player.user_id
          ? `/classic/index.html${base}/${encode(player.user_id)}`
          : `/classic/index.html?player=${encode(name)}${base}`;
        return [`Open in ${fleet.fleet_name || fleet.fleet_id}`, href];
      }),
      ['People and roles', '/roster/index.html'], ['Moderation', '/modbench/index.html'],
    ], existing));
  }
  // Keep unchanged results mounted while an asynchronous player search completes.
  // This preserves expanded rows and keyboard focus.
  const visible = rows.slice(0, 40);
  for (const [index, node] of visible.entries()) {
    const current = results.children[index];
    if (node !== current) results.insertBefore(node, current ?? null);
  }
  while (results.children.length > visible.length) results.lastElementChild.remove();
  status.textContent = [indexState, playerState, rows.length > 40 ? 'Showing the first 40 results. Refine your search.' : '',
    !rows.length && term && !indexState && !playerState ? 'No matches.' : ''].filter(Boolean).join(' ');
}

function update() {
  clearTimeout(timer);
  playerController?.abort();
  const raw = search.value.trim();
  const term = raw.toLowerCase();
  render(term, [], raw.length >= 2 ? 'Searching players…' : '');
  if (raw.length < 2) return;
  const controller = new AbortController();
  playerController = controller;
  timer = setTimeout(async () => {
    try {
      const data = await api('player.search', { username: raw, limit: 8 }, controller.signal);
      if (!controller.signal.aborted) render(term, list(data));
    } catch {
      if (!controller.signal.aborted) render(term, [], 'Player lookup unavailable.');
    }
  }, 240);
}

async function loadFleets() {
  try {
    const keys = await invoke('credentials_list');
    if (!keys.length) {
      indexState = 'Set A2VIEW_KEY_FILE on the server to connect to Orion Drift.';
      return;
    }
    let page = 1;
    let data;
    do {
      data = await api('fleet.list', { page, page_size: 32, include_stations: true, include_offline_fleets: true });
      fleets.push(...list(data));
      page += 1;
      indexState = page <= Number(data?.page?.pages) ? 'Loading more fleets and stations…' : '';
      update();
    } while (page <= Number(data?.page?.pages));
  } catch (error) {
    indexState = error.message ?? String(error);
  } finally {
    update();
  }
}
search.addEventListener('input', update);
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !event.target.matches('input, textarea, [contenteditable]')) {
    event.preventDefault();
    search.focus();
  }
});
update();
loadFleets();
