// "/fleets/:id/server-events" (official node 33) and "…/stations/:stationId/server-events"
// (node 39): the raw server event log. stations.js calls this with the station context, which
// has a `stationId`. The official pages also draw a players-over-time chart with a chart
// library; classic has no dependencies, so the chart is left out.
import { ago, api, dateTime, failure, h, list, loadingBar, pager, refreshButton, show } from '../lib.js';

// `event_data` is a JSON string. Returns undefined if it is not JSON.
export function parseEventData(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return undefined; }
}
export const when = (iso) => (dateTime(iso) ? `${dateTime(iso)} (${ago(iso)})` : '');

function row(fleetId, event) {
  const data = parseEventData(event.event_data);
  const players = list(data?.players).map((player) => String(player?.playerName ?? ''));
  return h('tr', {},
    h('td', { text: when(event.timestamp) }),
    h('td', {}, h('a', {
      href: `#/fleets/${encodeURIComponent(fleetId)}/stations/${encodeURIComponent(event.station_id ?? '')}`,
      text: String(event.station_id ?? ''),
    })),
    h('td', { text: String(event.event_type ?? '') }),
    h('td', {}, players.flatMap((name, index) => (index ? [h('br'), name] : [name]))),
    h('td', {}, h('pre', { class: 'st-event-data', tabindex: '0' },
      h('code', { text: data === undefined ? String(event.event_data ?? '') : JSON.stringify(data, null, 2) }))));
}

export default function serverEvents({ fleetId, stationId, fresh }) {
  const amounts = [8, 16, 32, 64, 128, 256, 512];
  let page = 1;
  let limit = 16;
  const top = [
    h('h1', { class: 'h1 st-center', text: 'Server Events' }),
    h('p', { class: 'st-center', text: 'Raw view of all events that have been uploaded by the server.' }),
    h('div', { class: 'st-actions st-end' }, refreshButton(() => { page = 1; load(); })),
  ];
  let ticket = 0;
  async function load() {
    const current = ++ticket;
    const latest = () => fresh() && current === ticket; // a later Refresh or page change wins
    show(...top, loadingBar('Loading server events'));
    let data;
    try {
      const paging = { page_size: limit, page };
      data = await (stationId ? api('events.station', { stationId, ...paging }) : api('events.fleet', { fleetId, ...paging }));
    } catch (err) {
      if (latest()) show(...top, failure(err));
      return;
    }
    if (!latest()) return;
    const rows = list(data?.items).map((event) => row(fleetId, event));
    const size = h('select', { class: 'select', onchange: (event) => { limit = Number(event.target.value); page = 1; load(); } },
      amounts.map((amount) => h('option', { value: amount, text: amount })));
    size.value = String(limit);
    show(...top,
      h('div', { class: 'st-scroll' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Timestamp', 'Station', 'Event Type', 'Players', 'Event Data'].map((text) => h('th', { text })))),
        h('tbody', {}, rows))),
      h('div', { class: 'toolbar' },
        h('label', {}, 'Events per page ', size),
        pager(page, Number(data?.page?.pages) || 1, (next) => { page = next; load(); })));
  }
  return load();
}
