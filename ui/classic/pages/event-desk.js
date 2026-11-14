// "/fleets/:id/event-desk": the Event host preset's landing page (presets.js). Not on the
// official site. What is coming up and which stations are up, on one screen.
import { ago, api, canRead, dateTime, failure, h, icon, list, loadingBar, parseTime, refreshButton, show } from '../lib.js';
import { createEventDialog } from './events.js';
import { stationStatus } from './stations.js';

const SHOWN = 10;

function panel(title, more, ...children) {
  return h('section', { class: 'card desk-panel' },
    h('header', { class: 'toolbar' }, h('h2', { class: 'h3', text: title }), more), ...children);
}

export default async function eventDesk({ fleetId, fleet, base, fresh }) {
  // Stations come with the fleet already loaded: online and visible first, then by players.
  const rank = (item) => (item.online ? (item.disabled ? 1 : 2) : 0);
  const shown = list(fleet.stations)
    .sort((a, b) => rank(b) - rank(a) || Number(b.player_count ?? 0) - Number(a.player_count ?? 0));
  const stations = panel('Stations now',
    h('a', { class: 'anchor', href: `${base}/stations`, text: 'All stations' }),
    shown.length ? h('ul', { class: 'desk-list' }, ...shown.map((item) => h('li', {},
      h('a', { href: `${base}/stations/${encodeURIComponent(item.station_id ?? '')}`, text: item.station_name ?? item.station_id ?? '' }),
      stationStatus(item),
      h('span', { class: 'status', text: `${Number(item.player_count ?? 0).toLocaleString()} players` }))))
      : h('p', { text: 'No Stations Found' }));

  const eventsBody = h('div', {}, loadingBar('Loading events'));
  const events = panel('Coming up', h('span', { class: 'toolbar' },
    h('button', { class: 'btn btn-sm ghost-primary', type: 'button', onclick: () => createEventDialog({ fleetId, fleet, fresh }) },
      'Create Event', icon('plus')),
    h('a', { class: 'anchor', href: `${base}/events`, text: 'All events' })), eventsBody);

  show(h('header', { class: 'toolbar' },
    h('h1', { class: 'h1' }, 'Event desk: ', h('span', { class: 'gradient', text: fleet.fleet_name ?? fleetId })),
    refreshButton()),
  h('div', { class: 'desk-grid' }, events, stations));

  if (!(await canRead('fleetEvents.list', { fleetId, limit: 1 }))) { if (fresh()) events.remove(); return; }
  try {
    const data = await api('fleetEvents.list', { fleetId, get_past_events: false, limit: 50 });
    if (!fresh()) return;
    const rows = list(data?.events).sort((a, b) => (parseTime(a.start_time) || 0) - (parseTime(b.start_time) || 0));
    eventsBody.replaceChildren(rows.length ? h('ul', { class: 'desk-list' }, ...rows.slice(0, SHOWN).map((event) => {
      const start = parseTime(event.start_time);
      const ongoing = start <= Date.now() && start + Number(event.duration) * 60000 > Date.now();
      return h('li', {},
        h('a', { href: `${base}/events/${encodeURIComponent(event.event_id)}`, text: event.title ?? event.event_id }),
        h('span', { text: dateTime(event.start_time) }),
        h('span', { class: ongoing ? 'chip ok' : 'status', text: ongoing ? 'Ongoing' : ago(event.start_time) }));
    })) : h('p', { text: 'No upcoming events.' }));
  } catch (err) { if (fresh()) eventsBody.replaceChildren(failure(err)); }
}
