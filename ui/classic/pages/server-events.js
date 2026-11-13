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

// Event types seen in the API so far. The API filters by one exact type; "Other" takes any.
const TYPES = ['state', 'gamemode_stopped', 'netvars'];

export default function serverEvents({ fleetId, stationId, fresh }) {
  const amounts = [8, 16, 32, 64, 128, 256, 512];
  let page = 1;
  let limit = 16;
  let events = [];
  const results = h('div');
  const reload = () => { page = 1; load(); };

  // Filters: the type is asked of the server; the search narrows the page already loaded.
  const type = h('select', { class: 'select', 'aria-label': 'Event type', onchange: () => {
    other.hidden = type.value !== 'other';
    if (type.value !== 'other' || other.value.trim()) reload();
  } }, h('option', { value: '', text: 'All event types' }), TYPES.map((t) => h('option', { value: t, text: t })),
  h('option', { value: 'other', text: 'Other type…' }));
  const other = h('input', { class: 'input st-filter-other', type: 'text', placeholder: 'event_type', 'aria-label': 'Other event type',
    hidden: true, onchange: reload });
  const search = h('input', { class: 'input st-filter-search', type: 'search', placeholder: 'Search players, station or data',
    'aria-label': 'Search the events on this page', oninput: () => draw() });
  const eventType = () => (type.value === 'other' ? other.value.trim() : type.value);

  const top = [
    h('h1', { class: 'h1 st-center', text: 'Server Events' }),
    h('p', { class: 'st-center', text: 'Raw view of all events that have been uploaded by the server.' }),
    h('div', { class: 'toolbar st-filters' }, h('div', { class: 'toolbar' }, type, other, search), refreshButton(reload)),
  ];
  let ticket = 0;
  let pages = 1;
  let loading = true; // while a page is on its way, the search has nothing to narrow

  function draw() {
    if (loading) return;
    const query = search.value.trim().toLowerCase();
    const shown = query ? events.filter((event) => [event.station_id, event.event_type, event.event_data]
      .some((value) => String(value ?? '').toLowerCase().includes(query))) : events;
    const size = h('select', { class: 'select', onchange: (event) => { limit = Number(event.target.value); reload(); } },
      amounts.map((amount) => h('option', { value: amount, text: amount })));
    size.value = String(limit);
    results.replaceChildren(
      query && h('p', { class: 'status', text: `Showing ${shown.length} of ${events.length} events on this page` }),
      h('div', { class: 'st-scroll' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Timestamp', 'Station', 'Event Type', 'Players', 'Event Data'].map((text) => h('th', { text })))),
        h('tbody', {}, shown.length ? shown.map((event) => row(fleetId, event))
          : h('tr', {}, h('td', { colspan: 5, text: 'No events match.' }))))),
      h('div', { class: 'toolbar' },
        h('label', {}, 'Events per page ', size),
        pager(page, pages, (next) => { page = next; load(); })));
  }

  async function load() {
    const current = ++ticket;
    const latest = () => fresh() && current === ticket; // a later Refresh or page change wins
    loading = true;
    events = [];
    results.replaceChildren(loadingBar('Loading server events'));
    let data;
    try {
      const query = { page_size: limit, page, ...(eventType() ? { event_type: eventType() } : {}) };
      data = await (stationId ? api('events.station', { stationId, ...query }) : api('events.fleet', { fleetId, ...query }));
    } catch (err) {
      if (latest()) results.replaceChildren(failure(err));
      return;
    }
    if (!latest()) return;
    loading = false;
    events = list(data?.items);
    pages = Number(data?.page?.pages) || 1;
    draw();
  }
  show(...top, results);
  return load();
}
