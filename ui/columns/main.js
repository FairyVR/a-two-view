// Columns: browse by drilling right. Each column is a list; picking an item opens the next.
// The last column shows every field the API returned for the picked item, nested ones folded.
import { $, ago, api, h, list, loadKeys, manageKeys, message, openSettings, openableFleets, prefs, stationState, useKey } from './core.js';

const rows = (data, key) => (Array.isArray(data) ? data : list(data?.[key]));
// Each section: how to list it for a fleet, how to name an item, and (optionally) a fuller read.
const SECTIONS = [
  { label: 'Overview', leaf: true, load: (f) => api('fleet.get', { fleetId: f }) },
  { label: 'Stations', load: async (f) => list((await api('fleet.get', { fleetId: f }))?.stations),
    name: (s) => s.station_name ?? s.station_id, note: (s) => `${s.player_count ?? 0}`, dot: (s) => stationState(s)[0],
    more: (s) => api('station.get', { stationId: s.station_id }) },
  { label: 'Players', load: async (f) => rows(await api('player.listByFleet', { fleetId: f, page_size: 128, page: 1, include_roles: true }), 'items'),
    name: (p) => p.username ?? p.user_id, note: (p) => ago(p.last_login),
    more: (p, f) => api('player.get', { fleetId: f, userId: p.user_id }) },
  { label: 'Roles', load: async (f) => rows(await api('roles.list', { fleetId: f }), 'roles'),
    name: (r) => r.role_name ?? r.role_id, note: (r) => `${list(r.permissions).length} perms` },
  { label: 'Events', load: async (f) => rows(await api('fleetEvents.list', { fleetId: f, get_past_events: true, limit: 100 }), 'events'),
    name: (e) => e.title ?? e.event_id, note: (e) => ago(e.start_time) },
  { label: 'Bans', load: async (f) => rows(await api('moderation.bans', { fleetId: f, include_revoked: true, include_expired: true }), 'bans'),
    name: (b) => b.username ?? b.user_id, note: (b) => (b.revoked ? 'revoked' : b.expiration ? ago(b.expiration) : 'permanent') },
  { label: 'Reports', load: async (f) => rows(await api('reports.list', { fleetId: f, limit: 500 }), 'items'),
    name: (r) => r.reported_username ?? r.reported_player_id, note: (r) => ago(r.created) },
  { label: 'Server events', load: async (f) => rows(await api('events.fleet', { fleetId: f, page_size: 100 }), 'items'),
    name: (e) => e.event_type, note: (e) => ago(e.timestamp) },
  { label: 'Config', leaf: true, load: (f) => api('fleet.config.get', { fleetId: f }) },
];

let fleets = [];
const picked = { fleet: null, section: null, item: null };
let listed = null; // { key, data }: the open section's answer, so picking an item does not ask again
let ticket = 0; // bumped on every pick, so a slow answer cannot draw over a newer pick

function column(title, items, { filter = false, current, onPick, className = '' } = {}) {
  const ul = h('ul');
  const search = filter ? h('input', { type: 'search', placeholder: 'Filter', 'aria-label': `Filter ${title}` }) : null;
  const draw = () => {
    const q = (search?.value ?? '').toLowerCase();
    ul.replaceChildren(...items.filter((item) => !q || item.label.toLowerCase().includes(q)).map((item) =>
      h('li', {}, h('button', { type: 'button', class: item.leaf ? 'leaf' : '', 'aria-current': String(item === current),
        onclick: () => onPick(item) },
      item.dot && h('i', { class: `dot ${item.dot}` }), h('span', { text: item.label }), item.note && h('small', { text: item.note })))));
  };
  search?.addEventListener('input', draw);
  draw();
  return h('section', { class: `col ${className}` }, h('h2', { text: title }), search, ul);
}
const waiting = (title) => h('section', { class: 'col' }, h('h2', { text: title }), h('progress', { 'aria-label': `Loading ${title}` }));
const failed = (title, err) => h('section', { class: 'col' }, h('h2', { text: title }),
  h('p', { class: `note ${err.refused ? '' : 'bad'}`, text: err.refused ? 'This key cannot read this.' : message(err) }));

// Every field, nested objects and lists folded.
function fields(value) {
  if (value === null || typeof value !== 'object') return h('dd', { text: String(value) });
  const entries = Object.entries(value);
  if (!entries.length) return h('dd', { text: Array.isArray(value) ? '[]' : '{}' });
  return h('dl', {}, entries.flatMap(([key, inner]) => (inner && typeof inner === 'object'
    ? [h('details', {}, h('summary', { text: `${key} (${Array.isArray(inner) ? inner.length : Object.keys(inner).length})` }), fields(inner))]
    : [h('dt', { text: key }), fields(inner)])));
}
const detail = (title, value) => h('section', { class: 'col detail' }, h('h2', { text: title }), h('div', { class: 'fields' }, fields(value)));

async function draw() {
  const mine = ++ticket;
  const fresh = () => mine === ticket;
  const cols = [];
  const fleetItems = fleets.map((f) => ({ label: f.fleet_name ?? f.fleet_id, value: f,
    note: `${list(f.stations).filter((s) => s.online).length} up` }));
  const currentFleet = fleetItems.find((item) => item.value.fleet_id === picked.fleet?.fleet_id);
  cols.push(column('Fleets', fleetItems, { filter: true, current: currentFleet,
    onPick: (item) => { Object.assign(picked, { fleet: item.value, section: null, item: null }); draw().catch(report); } }));
  $('path').textContent = [picked.fleet?.fleet_name, picked.section?.label, picked.item?.label].filter(Boolean).join(' › ');
  if (picked.fleet) {
    const sectionItems = SECTIONS.map((s) => ({ label: s.label, leaf: s.leaf, value: s }));
    cols.push(column('Sections', sectionItems, { current: sectionItems.find((i) => i.value === picked.section),
      onPick: (item) => { Object.assign(picked, { section: item.value, item: null }); draw().catch(report); } }));
  }
  const section = picked.section;
  const show = (extra) => { if (fresh()) $('columns').replaceChildren(...cols, ...extra); };
  if (!section) return show([]);
  show([waiting(section.label)]);
  const fleetId = picked.fleet.fleet_id;
  try {
    const key = `${fleetId}/${section.label}`;
    if (listed?.key !== key) listed = { key, data: await section.load(fleetId) };
    if (!fresh()) return;
    const { data } = listed;
    if (section.leaf) return show([detail(section.label, data)]);
    const items = list(data).map((value) => ({ label: String(section.name(value) ?? ''), note: section.note?.(value),
      dot: section.dot?.(value), leaf: !section.more, value }));
    const current = items.find((item) => item.value === picked.item?.value)
      ?? items.find((item) => picked.item && item.label === picked.item.label);
    cols.push(column(`${section.label} (${items.length})`, items, { filter: true, current,
      onPick: (item) => { picked.item = item; draw().catch(report); } }));
    if (!current) return show([]);
    picked.item = current;
    if (!section.more) return show([detail(current.label, current.value)]);
    show([waiting(current.label)]);
    try {
      const full = await section.more(current.value, fleetId);
      show([detail(current.label, full)]);
    } catch (err) { show([failed(current.label, err)]); }
  } catch (err) { show([failed(section.label, err)]); }
  $('columns').scrollLeft = $('columns').scrollWidth;
}

async function start() {
  const keys = await loadKeys();
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = keys.find((key) => key.id === prefs.get('credential'))?.id ?? keys[0]?.id ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('columns').replaceChildren(h('section', { class: 'col' }, h('h2', { text: 'Fleets' }),
      h('p', { class: 'note', text: 'No API key yet.' }), h('button', { type: 'button', text: 'Add an API key', onclick: () => manageKeys().then(start) })));
  }
  listed = null;
  $('columns').replaceChildren(waiting('Fleets'));
  fleets = await openableFleets();
  await draw();
}
const report = (err) => $('columns').replaceChildren(h('p', { class: 'note bad', role: 'alert', text: message(err) }));

$('settings').addEventListener('click', () => openSettings().catch(report));
$('refresh').addEventListener('click', () => start().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); Object.assign(picked, { fleet: null, section: null, item: null }); start().catch(report); });
start().catch(report);
