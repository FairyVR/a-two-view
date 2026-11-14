// "/fleets/:id" : the fleet overview.
import { fleetLogo, h, list, refreshButton, show, statusChip } from '../lib.js';

export default function overview({ fleetId, fleet }) {
  const online = list(fleet.stations).some((station) => station.online);
  const name = h('span', { class: 'gradient cool', text: fleet.fleet_name ?? '' });
  // Fleets pick their own two colours. Only plain hex values are accepted from the API.
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  if (hex.test(fleet.config?.primary_color ?? '')) name.style.setProperty('--from', fleet.config.primary_color);
  if (hex.test(fleet.config?.secondary_color ?? '')) name.style.setProperty('--to', fleet.config.secondary_color);
  show(
    fleetLogo(fleetId, 'fleet-logo-large', fleet.config?.logo),
    h('h2', { class: 'h2', text: 'Welcome to ' }, name, ' Fleet!'),
    h('p', { class: 'toolbar' }, h('span', {}, 'Status: ', statusChip(online ? 'ok' : 'bad', online ? 'Online' : 'Offline', online ? 'Online' : 'Offline')), refreshButton()),
    h('h3', { class: 'h3', text: 'Fleet Config:' }),
    h('pre', { tabindex: '0', text: JSON.stringify(fleet.config ?? {}, null, 2) }),
  );
}
