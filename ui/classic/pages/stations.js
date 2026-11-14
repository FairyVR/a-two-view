// "/fleets/:id/stations" : the stations table (official node 34), and the router for one
// station's pages, "…/stations/:stationId/<section>", under the station tab strip (node 5).
import { ago, api, appSettings, canRead, failure, fleetRefused, h, icon, list, loadingBar, prefs, refreshButton, show, statusChip, subtabs, tab, toggle }
  from '../lib.js';
import overview from './station-overview.js';
import customization from './station-customization.js';
import matchHistory from './station-match-history.js';
import serverEvents from './server-events.js';
import adminSettings from './station-admin-settings.js';

// Same order, labels and icons as the official station menu. A tab whose read this key is
// refused is hidden (see stationRefused).
const SECTIONS = [
  ['customization', 'Customization', 'palette', customization],
  ['match-history', 'Match History', 'stadium', matchHistory],
  ['server-events', 'Server Events', 'text-long', serverEvents],
  ['admin-settings', 'Admin Settings', 'security', adminSettings],
];

// The station tabs to hide: those whose read was refused. Admin Settings holds only the move
// and delete actions, so it shows only with the additional options on, and only when the
// fleet's Admin Settings shows.
async function stationRefused(fleetId, stationId) {
  const [config, events, fleetHidden] = await Promise.all([
    canRead('station.config.get', { stationId }),
    canRead('events.station', { stationId, page_size: 1 }),
    fleetRefused(fleetId),
  ]);
  const hidden = new Set();
  if (!config) hidden.add('customization');
  if (!events) hidden.add('match-history').add('server-events');
  if (!appSettings.additionalOptions || fleetHidden.has('admin-settings')) hidden.add('admin-settings');
  return hidden;
}

// Each station page is called with { fleetId, fleet, stationId, station, base, rest, fresh }:
// `station` is the station.get data and `base` is "#/fleets/<id>/stations/<stationId>".
async function station({ fleetId, fleet, base, rest, fresh }) {
  const [stationId, section, ...tail] = rest;
  show(loadingBar('Loading station'));
  const data = await api('station.get', { stationId });
  if (!fresh()) return;
  if (!data?.station_id) return show(failure('Station not found.'));
  const stationBase = `${base}/stations/${encodeURIComponent(stationId)}`;
  const drawTabs = (hidden) => subtabs(
    tab(stationBase, !section, h('span', { class: 'eyebrow', text: 'Station' }),
      h('span', { class: 'gradient', text: data.station_name ?? stationId })),
    ...SECTIONS.filter(([slug]) => hidden && !hidden.has(slug))
      .map(([slug, label, glyph]) => tab(`${stationBase}/${slug}`, section === slug, icon(glyph), label)));
  drawTabs(null);
  stationRefused(fleetId, stationId).then((hidden) => { if (fresh()) drawTabs(hidden); });
  const page = section ? SECTIONS.find(([slug]) => slug === section)?.[3] : overview;
  if (!page) return show(failure('There is no such station page.'));
  return page({ fleetId, fleet, stationId, station: data, base: stationBase, rest: tail, fresh });
}

// Shared with the event desk.
export function stationStatus(item) {
  const [kind, label] = !item.online ? ['bad', 'Offline']
    : item.disabled ? ['warn', 'Online, but not visible in-game']
    : ['ok', 'Online'];
  return statusChip(kind, label);
}

export default function stations(context) {
  const { fleet, base, rest } = context;
  if (rest.length) return station(context);
  const onlineOnly = prefs.get('onlineStations') === '1';
  const shown = list(fleet.stations)
    .filter((item) => !onlineOnly || (item.online && !item.disabled))
    .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')));
  const header = h('div', { class: 'toolbar' },
    h('div', { class: 'h3 grow', text: 'Stations' }),
    toggle('Only show online stations', 'onlineStations'),
    refreshButton());
  if (!shown.length) return show(header, h('div', { class: 'h3', text: 'No Stations Found' }));

  const rows = shown.map((item) => {
    const href = `${base}/stations/${encodeURIComponent(item.station_id ?? '')}`;
    return h('tr', { onclick: (event) => { if (!event.target.closest('a')) location.hash = href; } },
      h('td', {}, h('a', { class: 'h5', href, text: item.station_name ?? item.station_id ?? '' })),
      h('td', { text: ago(item.created) }),
      h('td', { class: 'hide-sm', text: item.region ?? '' }),
      h('td', { class: 'hide-sm' }, h('code', { text: String(item.version ?? '') })),
      h('td', {}, stationStatus(item)),
      h('td', {}, h('code', { text: String(item.player_count ?? 0) })));
  });
  show(
    header,
    h('table', { class: 'table interactive' },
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
