// "/fleets/:id/stations" : the stations table. Station pages ("…/stations/:stationId/…")
// are not built yet.
import { ago, h, list, notBuilt, prefs, refreshButton, show, statusChip, toggle } from '../lib.js';

export default function stations({ fleet, rest }) {
  if (rest.length) return notBuilt('This station page');
  const onlineOnly = prefs.get('onlineStations') === '1';
  const shown = list(fleet.stations)
    .filter((station) => !onlineOnly || (station.online && !station.disabled))
    .sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')));
  const header = h('div', { class: 'toolbar' },
    h('div', { class: 'h3 grow', text: 'Stations' }),
    toggle('Only show online stations', 'onlineStations'),
    refreshButton());
  if (!shown.length) return show(header, h('div', { class: 'h3', text: 'No Stations Found' }));

  const rows = shown.map((station) => {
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
