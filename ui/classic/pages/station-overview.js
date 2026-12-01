// "/fleets/:id/stations/:stationId" : the station overview (official node 35).
import { ago, api, appSettings, confirmDialog, h, icon, rerender, restartValue, show, statusChip } from '../lib.js';

export default function stationOverview({ stationId, station }) {
  const name = h('span', { class: 'gradient cool', text: station.station_name ?? '' });
  // The official page colours the name with both station colours, only when both are set.
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const { primary_color: from, secondary_color: to } = station.config ?? {};
  if (hex.test(from ?? '') && hex.test(to ?? '')) {
    name.style.setProperty('--from', from);
    name.style.setProperty('--to', to);
  }
  // The official dashboard restarts a station by setting this key to a new random number;
  // the current one is read first so the new one differs (unknown if the read fails).
  const restart = () => confirmDialog('Please Confirm',
    'Are you sure you wish to restart this station? This will crash the server, and it will only restart if autorestart is enabled.',
    async () => {
      const config = await api('station.config.get', { stationId, include_fleet_config: false, include_event_config: false }).catch(() => null);
      await api('station.config.set', { stationId }, { 'config.manualResetTrigger': restartValue(config?.['config.manualResetTrigger']) });
      rerender();
    });
  const row = (label, value) => h('tr', {}, h('th', { scope: 'row', text: label }), h('td', {}, value));
  const details = h('section', { class: 'station-details', 'aria-labelledby': 'station-title' },
    h('h1', { class: 'h2', id: 'station-title', text: 'Welcome to ' }, name),
    h('table', { class: 'table st-info' }, h('tbody', {},
      row('Name', String(station.station_name ?? '')),
      row('Started', ago(station.created)),
      row('Region', String(station.region ?? '')),
      row('IP', String(station.ip ?? '—')),
      row('Session ID', String(station.session_id ?? '-')),
      row('Version', String(station.version ?? '-')),
      row('Online', statusChip(station.online ? 'ok' : 'bad', station.online ? 'Online' : 'Offline')))),
    appSettings.additionalOptions && h('div', { class: 'station-controls' },
      h('button', { class: 'btn ghost-primary', type: 'button', onclick: restart },
        icon('refresh'), 'Restart station')));
  show(h('div', { class: 'station-overview' }, details,
    h('div', { class: 'station-art', 'aria-hidden': 'true' },
      h('img', { src: 'station-overview.webp', alt: '', width: 2227, height: 1155 }))));
}
