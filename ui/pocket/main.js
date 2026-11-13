// Pocket: phone-style. Pick a fleet once, then Live, People and Reports are a thumb away.
// Writes are left to classic; this is for checking in quickly.
import { $, ago, api, h, list, loadKeys, manageKeys, message, openSettings, openableFleets, prefs, stationState, useKey } from './core.js';

let fleet = null; // the fleet.list entry picked on the Fleets tab
let tab = 'fleets';
let backTo = null; // a function that redraws the previous screen, for the header's Back
let ticket = 0;

const loading = (label) => h('progress', { 'aria-label': label });
const failure = (err) => h('p', { class: 'error', role: 'alert', text: err.refused ? 'This key cannot read this.' : message(err) });
const card = (onclick, ...children) => h(onclick ? 'button' : 'div', { class: 'card', type: onclick ? 'button' : null, onclick }, ...children);
const row = (...children) => h('div', { class: 'row' }, ...children);

function screen(title, nodes, back = null) {
  $('title').textContent = title;
  backTo = back;
  $('back').hidden = !back;
  $('view').replaceChildren(...nodes.flat().filter((node) => node != null && node !== false));
  $('view').scrollTop = 0;
  for (const button of $('tabbar').querySelectorAll('button')) {
    button.setAttribute('aria-current', button.dataset.tab === tab ? 'page' : 'false');
    button.disabled = button.dataset.tab !== 'fleets' && !fleet;
  }
}
// Runs one screen's loads; a newer tap makes older answers drop.
async function guarded(title, load, back) {
  const mine = ++ticket;
  screen(title, [loading(title)], back);
  try {
    const nodes = await load();
    if (mine === ticket) screen(title, nodes, back);
  } catch (err) { if (mine === ticket) screen(title, [failure(err)], back); }
}

const VIEWS = {
  async fleets() {
    const keys = await loadKeys();
    if (!keys.length) return [card(null, h('strong', { text: 'No API key yet' }), h('button', { class: 'primary', type: 'button', text: 'Add an API key', onclick: () => manageKeys().then(go.bind(null, 'fleets')) }))];
    const picker = keys.length > 1 && h('select', { 'aria-label': 'API key', onchange: (e) => { useKey(e.target.value); fleet = null; go('fleets'); } },
      keys.map((key) => h('option', { value: key.id, text: key.label, selected: key.id === (prefs.get('credential') ?? keys[0].id) })));
    const fleets = await openableFleets();
    return [picker, !fleets.length && h('p', { class: 'muted', text: 'This key cannot open any fleet.' }),
      fleets.map((f) => {
        const up = list(f.stations).filter((s) => s.online);
        return card(() => { fleet = f; go('live'); },
          row(h('strong', { text: f.fleet_name ?? f.fleet_id }), h('span', { class: 'pill', text: `${up.length} up` })),
          h('small', { text: `${up.reduce((n, s) => n + Number(s.player_count ?? 0), 0)} players online` }));
      })];
  },
  async live() {
    const data = await api('fleet.get', { fleetId: fleet.fleet_id });
    const stations = list(data?.stations).sort((a, b) => Number(!!b.online) - Number(!!a.online) || Number(b.player_count ?? 0) - Number(a.player_count ?? 0));
    const up = stations.filter((s) => s.online);
    return [h('div', { class: 'stats' },
      card(null, h('span', { class: 'big', text: String(up.reduce((n, s) => n + Number(s.player_count ?? 0), 0)) }), h('small', { text: 'players' })),
      card(null, h('span', { class: 'big', text: String(up.length) }), h('small', { text: 'online' })),
      card(null, h('span', { class: 'big', text: String(stations.length) }), h('small', { text: 'stations' }))),
    h('p', { class: 'section', text: 'Stations' }),
    stations.map((s) => {
      const [state, label] = stationState(s);
      return card(() => stationView(s),
        row(h('strong', { text: s.station_name ?? s.station_id }), h('span', { class: `pill ${state}`, text: label })),
        h('small', { text: `${s.player_count ?? 0} players · ${s.region ?? ''} · started ${ago(s.created)}` }));
    })];
  },
  async people() {
    const results = h('div', { class: 'stack' });
    const input = h('input', { type: 'search', placeholder: 'Search players', 'aria-label': 'Search players' });
    const search = async () => {
      results.replaceChildren(loading('Searching'));
      try {
        const data = await api('player.listByFleet', { fleetId: fleet.fleet_id, page_size: 30, page: 1, ...(input.value.trim() ? { search_string: input.value.trim() } : {}) });
        const people = list(data?.items);
        results.replaceChildren(...(people.length ? people.map((p) => card(() => personView(p),
          h('strong', { text: p.username ?? p.user_id }), h('small', { text: `last seen ${ago(p.last_login) || 'never'}` })))
          : [h('p', { class: 'muted', text: 'No players found.' })]));
      } catch (err) { results.replaceChildren(failure(err)); }
    };
    const form = h('form', { onsubmit: (e) => { e.preventDefault(); search(); } }, input);
    search();
    return [form, results];
  },
  async reports() {
    const data = await api('reports.list', { fleetId: fleet.fleet_id, limit: 50 });
    const reports = list(data?.items);
    return reports.length ? reports.map((r) => card(null,
      row(h('strong', { text: r.reported_username ?? r.reported_player_id }), h('small', { text: ago(r.created) })),
      h('span', { text: r.reason ?? '' }), r.comments && h('small', { text: r.comments }),
      h('small', { text: `reported by ${r.reporting_username ?? r.reporting_player_id ?? 'unknown'}` })))
      : [h('p', { class: 'muted', text: 'No reports.' })];
  },
};
const TITLES = { fleets: 'Fleets', live: 'Live', people: 'People', reports: 'Reports' };

function go(next) {
  tab = next;
  const title = next === 'fleets' ? TITLES.fleets : `${TITLES[next]} · ${fleet?.fleet_name ?? ''}`;
  return guarded(title, VIEWS[next]);
}

function stationView(s) {
  const back = () => go('live');
  guarded(s.station_name ?? s.station_id, async () => {
    const [station, events] = await Promise.all([api('station.get', { stationId: s.station_id }),
      api('events.station', { stationId: s.station_id, page_size: 15 }).catch((err) => err)]);
    const [state, label] = stationState(station ?? s);
    return [card(null, row(h('strong', { text: station?.station_name ?? s.station_id }), h('span', { class: `pill ${state}`, text: label })),
      h('small', { text: `${station?.player_count ?? 0} players · version ${station?.version ?? '?'} · ${station?.region ?? ''}` }),
      h('small', { text: `started ${ago(station?.created)} · last event ${ago(station?.last_event)}` })),
    h('p', { class: 'section', text: 'Server events' }),
    events instanceof Error ? failure(events) : list(events?.items).map((e) => card(null,
      row(h('strong', { text: e.event_type }), h('small', { text: ago(e.timestamp) }))))];
  }, back);
}

function personView(p) {
  const back = () => go('people');
  guarded(p.username ?? p.user_id, async () => {
    const [bans, against] = await Promise.all([
      api('player.bans', { fleetId: fleet.fleet_id, userId: p.user_id, include_expired: true, include_revoked: true }).catch((err) => err),
      api('reports.againstUser', { fleetId: fleet.fleet_id, userId: p.user_id, limit: 20 }).catch((err) => err)]);
    const section = (title, value, draw) => [h('p', { class: 'section', text: title }),
      value instanceof Error ? failure(value) : draw(value)];
    return [card(null, h('strong', { text: p.username ?? p.user_id }), h('small', { text: `id ${p.user_id}` }),
      h('small', { text: `first seen ${ago(p.created)} · last seen ${ago(p.last_login) || 'never'}` })),
    section('Bans', bans, (data) => (list(data?.items).length ? list(data.items).map((b) => card(null,
      row(h('strong', { text: b.reason ?? 'No reason' }), h('span', { class: 'pill', text: b.revoked ? 'revoked' : b.expiration ? `ends ${ago(b.expiration)}` : 'permanent' })),
      h('small', { text: `since ${ago(b.timestamp)}` }))) : [h('p', { class: 'muted', text: 'None.' })])),
    section('Reports against', against, (data) => (list(data?.items).length ? list(data.items).map((r) => card(null,
      row(h('strong', { text: r.reason ?? '' }), h('small', { text: ago(r.created) })), r.comments && h('small', { text: r.comments })))
      : [h('p', { class: 'muted', text: 'None.' })]))];
  }, back);
}

$('tabbar').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-tab]');
  if (button && !button.disabled) go(button.dataset.tab);
});
$('back').addEventListener('click', () => backTo?.());
$('settings').addEventListener('click', () => openSettings().catch((err) => screen('Error', [failure(err)])));
go('fleets');
