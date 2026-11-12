// Classic: mirrors the official A2 station dashboard. Layout notes and what each official
// page does are in vault/Design/Dashboard Reference.md.
const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

// API data is untrusted: text always goes in as text, never as HTML.
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.filter((child) => child != null && child !== false));
  return node;
}
const icon = (name) => h('span', { class: `icon i-${name}`, 'aria-hidden': 'true' });
const list = (value) => (Array.isArray(value) ? value : []);
const slug = (label) => label.toLowerCase().replaceAll(' ', '-');
const message = (err) => String(err?.message ?? err);

// Small preferences. Storage can be unavailable, and the page must still work without it.
const prefs = {
  get(key) {
    try { return localStorage.getItem(`classic.${key}`); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(`classic.${key}`, value); } catch { /* not remembered */ }
  },
};

// Same order, labels and icons as the official fleet menu. The official dashboard hides
// tabs the signed-in user lacks a scope for; an API key's scopes are unknown here, so
// every tab is shown and the server decides.
const FLEET_TABS = [
  ['Stations', 'server'],
  ['Customization', 'palette'],
  ['Players', 'account'],
  ['Roles', 'key'],
  ['Events', 'trophy'],
  ['Server Events', 'text-long'],
  ['Moderation', 'account-alert'],
  ['Admin Settings', 'security'],
];

let keys = [];
let keySignature = '';
let fleet = null; // { id, data } for the fleet being viewed
let fleetPage = 1;
let renderId = 0;

async function api(endpointId, params) {
  const res = await invoke('endpoint_call', {
    endpointId,
    credentialId: $('credential').value || null,
    params,
  });
  if (res.ok) return res.data;
  const data = res.data;
  const detail = data && typeof data === 'object' ? (data.detail ?? data.error_name ?? data) : data;
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
  throw new Error(`The API answered ${res.status}: ${text.slice(0, 300)}`);
}

const show = (...nodes) => $('page').replaceChildren(h('div', { class: 'container' }, ...nodes));
const failure = (err) => h('p', { class: 'status bad', role: 'alert', text: message(err) });
const loadingBar = (label) => h('progress', { 'aria-label': label });
const manageKeys = () => invoke('credentials_manage').catch((err) => show(failure(err)));
const openDashboard = () => invoke('dashboard_open').catch((err) => show(failure(err)));

function toggle(label, key) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  input.checked = prefs.get(key) === '1';
  input.addEventListener('change', () => {
    prefs.set(key, input.checked ? '1' : '0');
    fleetPage = 1;
    route();
  });
  return h('label', { class: 'toggle' }, input, label);
}

function refreshButton() {
  const reload = () => {
    fleet = null;
    route();
  };
  return h('button', { class: 'btn filled-surface', type: 'button', 'aria-label': 'Refresh', title: 'Refresh', onclick: reload }, icon('refresh'));
}

// The official dashboard shows status as a blank coloured chip. The label keeps it from
// being colour-only.
const statusChip = (kind, label, text = ' ') =>
  h('span', { class: `chip ${kind}`, role: 'img', title: label, 'aria-label': label, text });

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function ago(iso) {
  if (typeof iso !== 'string') return '';
  // The API sends UTC times, some without a zone suffix.
  const time = Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(time)) return '';
  const seconds = (time - Date.now()) / 1000;
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return RELATIVE.format(Math.round(seconds), 'second');
}

// ── Pages ───────────────────────────────────────────────────────────────────────────

function landing() {
  $('page').replaceChildren(
    h('div', { class: 'container landing' },
      h('h1', { class: 'h1' }, h('span', { class: 'gradient cool', text: 'Station Dashboard' })),
      h('h4', { class: 'h4', text: 'Please ' },
        h('button', { class: 'btn btn-sm ghost-primary', type: 'button', text: 'Add an API key', onclick: manageKeys })),
    ),
  );
}

async function home(fresh) {
  const label = keys.find((key) => key.id === $('credential').value)?.label ?? '';
  const onlineOnly = prefs.get('onlineFleets') === '1';
  const body = h('tbody');
  const status = h('p', { class: 'status', role: 'status' });
  const pager = h('div', { class: 'pager' });
  const loading = loadingBar('Loading fleets');
  show(
    h('h1', { class: 'h1', text: 'Welcome ' }, h('span', { class: 'gradient', text: label }), '!'),
    h('h4', { class: 'h4', text: 'Please choose a fleet:' }),
    h('div', { class: 'toolbar' }, toggle('Only show online fleets', 'onlineFleets'), refreshButton()),
    loading,
    h('table', { class: 'table interactive' },
      h('thead', {}, h('tr', {},
        h('th', { text: 'Fleet Name' }),
        h('th', { class: 'hide-sm', text: 'Online' }),
        h('th', { class: 'num', text: 'Player Count' }))),
      body),
    status,
    pager,
  );

  try {
    const data = await api('fleet.list', {
      include_config: true,
      include_stations: true,
      include_offline_fleets: !onlineOnly,
      page_size: 32,
      page: fleetPage,
    });
    if (!fresh()) return;
    const fleets = list(data?.items).sort((a, b) => String(a.fleet_name ?? '').localeCompare(String(b.fleet_name ?? '')));
    for (const item of fleets) {
      const stations = list(item.stations);
      const online = stations.some((station) => station.online);
      const players = stations.reduce((sum, station) => sum + (Number(station.player_count) || 0), 0);
      const href = `#/fleets/${encodeURIComponent(item.fleet_id)}`;
      body.append(
        h('tr', { onclick: () => { location.hash = href; } },
          h('td', {}, h('a', { class: 'h5', href, text: item.fleet_name ?? item.fleet_id })),
          h('td', { class: 'hide-sm' }, statusChip(online ? 'ok' : 'bad', online ? 'Online' : 'Offline')),
          h('td', { class: 'num h5', text: String(players) })),
      );
    }
    if (!fleets.length) status.textContent = 'No fleets available';

    const pages = Number(data?.page?.pages) || 1;
    if (pages > 1) {
      const go = (page) => () => {
        fleetPage = page;
        route();
      };
      const previous = h('button', { class: 'btn btn-sm filled-surface', type: 'button', text: 'Previous', onclick: go(fleetPage - 1) });
      const next = h('button', { class: 'btn btn-sm filled-surface', type: 'button', text: 'Next', onclick: go(fleetPage + 1) });
      previous.disabled = fleetPage <= 1;
      next.disabled = fleetPage >= pages;
      pager.append(previous, `Page ${fleetPage} of ${pages}`, next);
    }
  } catch (err) {
    if (fresh()) status.replaceWith(failure(err));
  } finally {
    loading.remove();
  }
}

function renderTabs(id, current, name) {
  const base = `#/fleets/${encodeURIComponent(id)}`;
  const tab = (href, selected, ...children) =>
    h('a', { class: 'tab', href, 'aria-current': selected ? 'page' : null }, ...children);
  $('tabs').replaceChildren(
    h('a', { class: 'tab', href: '#/', 'aria-label': 'All fleets', title: 'All fleets' }, icon('home')),
    tab(base, !current, h('span', { class: 'eyebrow', text: 'Fleet' }), h('span', { class: 'gradient', text: name ?? '…' })),
    ...FLEET_TABS.map(([label, glyph]) => tab(`${base}/${slug(label)}`, current === slug(label), icon(glyph), label)),
  );
  $('tabs').hidden = false;
}

async function fleetView(id, tab, deeper, fresh) {
  renderTabs(id, tab, fleet?.id === id ? fleet.data?.fleet_name : null);
  if (fleet?.id !== id) {
    show(loadingBar('Loading fleet'));
    try {
      const data = await api('fleet.get', { fleetId: id });
      if (!fresh()) return;
      fleet = { id, data: data ?? {} };
    } catch (err) {
      if (fresh()) show(failure(err));
      return;
    }
    renderTabs(id, tab, fleet.data.fleet_name);
  }
  if (!tab) return fleetOverview(fleet.data);
  if (tab === 'stations' && !deeper) return stationsPage(fleet.data);
  const known = FLEET_TABS.find(([label]) => slug(label) === tab);
  return notBuilt(deeper || !known ? 'This page' : known[0]);
}

function fleetOverview(data) {
  const online = list(data.stations).some((station) => station.online);
  const name = h('span', { class: 'gradient cool', text: data.fleet_name ?? '' });
  // Fleets pick their own two colours. Only plain hex values are accepted from the API.
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  if (hex.test(data.config?.primary_color ?? '')) name.style.setProperty('--from', data.config.primary_color);
  if (hex.test(data.config?.secondary_color ?? '')) name.style.setProperty('--to', data.config.secondary_color);
  show(
    h('h2', { class: 'h2', text: 'Welcome to ' }, name, ' Fleet!'),
    h('p', { class: 'toolbar' }, h('span', {}, 'Status: ', statusChip(online ? 'ok' : 'bad', online ? 'Online' : 'Offline', online ? 'Online' : 'Offline')), refreshButton()),
    h('h3', { class: 'h3', text: 'Fleet Config:' }),
    h('pre', { tabindex: '0', text: JSON.stringify(data.config ?? {}, null, 2) }),
  );
}

function stationsPage(data) {
  const onlineOnly = prefs.get('onlineStations') === '1';
  const stations = list(data.stations)
    .filter((station) => !onlineOnly || (station.online && !station.disabled))
    .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')));
  const header = h('div', { class: 'toolbar' },
    h('div', { class: 'h3 grow', text: 'Stations' }),
    toggle('Only show online stations', 'onlineStations'),
    refreshButton());
  if (!stations.length) return show(header, h('div', { class: 'h3', text: 'No Stations Found' }));

  const rows = stations.map((station) => {
    const [kind, label] = !station.online ? ['bad', 'Offline']
      : station.disabled ? ['warn', 'Online, but not visible in-game']
      : ['ok', 'Online'];
    return h('tr', {},
      h('td', {}, h('div', { class: 'h5', text: station.station_name ?? station.station_id ?? '' })),
      h('td', { text: ago(station.created) }),
      h('td', { class: 'hide-sm', text: station.region ?? '' }),
      h('td', { class: 'hide-sm' }, h('code', { text: String(station.version ?? '') })),
      h('td', {}, statusChip(kind, label)),
      h('td', {}, h('code', { text: String(station.player_count ?? 0) })));
  });
  show(
    header,
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {},
        h('th', { text: 'Station Name' }),
        h('th', { text: 'Started' }),
        h('th', { class: 'hide-sm', text: 'Region' }),
        h('th', { class: 'hide-sm', text: 'Version' }),
        h('th', { text: 'Online' }),
        h('th', { text: 'Players' }))),
      h('tbody', {}, ...rows)),
  );
}

function notBuilt(title) {
  show(
    h('div', { class: 'h3', text: title }),
    h('p', { class: 'status', text: `${title} is not built in A-Two-View yet. It is available in the official dashboard.` }),
    h('p', {}, h('button', { class: 'btn ghost-primary', type: 'button', text: 'Open the official dashboard', onclick: openDashboard })),
  );
}

// ── Routing and start-up ────────────────────────────────────────────────────────────

// Routes follow the official dashboard's paths, after the "#".
function route() {
  const ticket = ++renderId;
  const fresh = () => ticket === renderId; // false once a newer navigation has started
  const [, section, id, tab, deeper] = location.hash.replace(/^#/, '').split('/');
  if (!keys.length) {
    $('tabs').hidden = true;
    return landing();
  }
  if (section === 'fleets' && id) return fleetView(decodeURIComponent(id), tab, deeper, fresh);
  $('tabs').hidden = true;
  return home(fresh);
}

function option(value, label, selected) {
  const node = h('option', { value, text: label });
  node.selected = !!selected;
  return node;
}

async function loadKeys() {
  keys = await invoke('credentials_list');
  const select = $('credential');
  const wanted = select.value || prefs.get('credential');
  select.replaceChildren(...keys.map((key) => option(key.id, key.label, key.id === wanted)));
  select.parentElement.hidden = keys.length < 2;
  const signature = keys.map((key) => key.id).join(',');
  const changed = signature !== keySignature;
  keySignature = signature;
  return changed;
}

async function start() {
  const [packs, settings] = await Promise.all([invoke('ui_packs_list'), invoke('settings_get'), loadKeys()]);
  $('pack').replaceChildren(...packs.map((pack) => option(pack.id, pack.name, pack.id === settings.uiPack)));
  route();
}

$('dashboard').addEventListener('click', openDashboard);
$('keys').addEventListener('click', manageKeys);
$('pack').addEventListener('change', (event) =>
  invoke('settings_update', { patch: { uiPack: event.target.value } }).catch((err) => show(failure(err))));
$('credential').addEventListener('change', (event) => {
  prefs.set('credential', event.target.value);
  fleet = null;
  fleetPage = 1;
  route();
});
window.addEventListener('hashchange', route);
// Keys are added and removed in another window, so look again when this one is focused.
window.addEventListener('focus', async () => {
  try {
    if (await loadKeys()) {
      fleet = null;
      route();
    }
  } catch (err) {
    show(failure(err));
  }
});

start().catch((err) => show(failure(err)));
