// "/fleets/:id/stations/:stationId" : the station overview (official node 35).
import { ago, api, appSettings, confirmDialog, h, icon, rerender, show, statusChip } from '../lib.js';

export default function stationOverview({ stationId, station }) {
  const name = h('span', { class: 'gradient cool', text: station.station_name ?? '' });
  // The official page colours the name with both station colours, only when both are set.
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const { primary_color: from, secondary_color: to } = station.config ?? {};
  if (hex.test(from ?? '') && hex.test(to ?? '')) {
    name.style.setProperty('--from', from);
    name.style.setProperty('--to', to);
  }
  // The official dashboard restarts a station by setting this key to a new random number.
  const restart = () => confirmDialog('Please Confirm',
    'Are you sure you wish to restart this station? This will crash the server, and it will only restart if autorestart is enabled.',
    async () => {
      await api('station.config.set', { stationId }, { 'config.manualResetTrigger': String(1 + Math.floor(Math.random() * 1000)) });
      rerender();
    });
  const row = (label, value) => h('tr', {}, h('th', { scope: 'row', text: label }), h('td', {}, value));
  show(
    h('h2', { class: 'h2', text: 'Welcome to ' }, name),
    h('table', { class: 'table st-info' }, h('tbody', {},
      row('Name', String(station.station_name ?? '')),
      row('Started', ago(station.created)),
      row('Region', String(station.region ?? '')),
      row('IP', String(station.ip ?? '')),
      row('Session ID', String(station.session_id ?? '-')),
      row('Version', String(station.version ?? '-')),
      row('Online', statusChip(station.online ? 'ok' : 'bad', station.online ? 'Online' : 'Offline')),
      // Restarting crashes the server, so it is one of the additional options (off by default).
      appSettings.additionalOptions && row('Restart', h('button',
        { class: 'btn ghost-primary', type: 'button', 'aria-label': 'Restart station', title: 'Restart station', onclick: restart },
        icon('refresh'))))),
  );
}
