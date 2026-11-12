// "/" : the fleet picker.
import { $, api, failure, h, list, loadingBar, pager, prefs, refreshButton, rerender, show, statusChip, toggle } from '../lib.js';

let page = 1;
export const resetHome = () => { page = 1; };

export default async function home({ keys, fresh }) {
  const label = keys.find((key) => key.id === $('credential').value)?.label ?? '';
  const onlineOnly = prefs.get('onlineFleets') === '1';
  const body = h('tbody');
  const status = h('p', { class: 'status', role: 'status' });
  const pages = h('div');
  const loading = loadingBar('Loading fleets');
  const firstPage = () => {
    page = 1;
    rerender();
  };
  show(
    h('h1', { class: 'h1', text: 'Welcome ' }, h('span', { class: 'gradient', text: label }), '!'),
    h('h4', { class: 'h4', text: 'Please choose a fleet:' }),
    h('div', { class: 'toolbar' }, toggle('Only show online fleets', 'onlineFleets', firstPage), refreshButton()),
    loading,
    h('table', { class: 'table interactive' },
      h('thead', {}, h('tr', {},
        h('th', { text: 'Fleet Name' }),
        h('th', { class: 'hide-sm', text: 'Online' }),
        h('th', { class: 'num', text: 'Player Count' }))),
      body),
    status,
    pages,
  );

  try {
    const data = await api('fleet.list', {
      include_config: true,
      include_stations: true,
      include_offline_fleets: !onlineOnly,
      page_size: 32,
      page,
    });
    if (!fresh()) return;
    const fleets = list(data?.items).sort((a, b) => String(a.fleet_name ?? '').localeCompare(String(b.fleet_name ?? '')));
    for (const item of fleets) {
      const stations = list(item.stations);
      const online = stations.some((station) => station.online);
      const players = stations.reduce((sum, station) => sum + (Number(station.player_count) || 0), 0);
      const href = `#/fleets/${encodeURIComponent(item.fleet_id)}`;
      body.append(
        h('tr', { onclick: () => { location.hash = href; } },
          h('td', {}, h('a', { class: 'h5', href, text: item.fleet_name ?? item.fleet_id })),
          h('td', { class: 'hide-sm' }, statusChip(online ? 'ok' : 'bad', online ? 'Online' : 'Offline')),
          h('td', { class: 'num h5', text: String(players) })),
      );
    }
    if (!fleets.length) status.textContent = 'No fleets available';
    pages.replaceWith(pager(page, Number(data?.page?.pages) || 1, (to) => {
      page = to;
      rerender();
    }));
  } catch (err) {
    if (fresh()) status.replaceWith(failure(err));
  } finally {
    loading.remove();
  }
}
