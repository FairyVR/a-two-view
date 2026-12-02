// "/" : the fleet picker.
import { api, canRead, dialog, failure, fleetLogo, h, icon, invoke, list, loadingBar, pager, prefs, refresh, refreshButton, rerender, show, statusChip, toggle }
  from '../lib.js';

let page = 1;
export const resetHome = () => { page = 1; };

// The official fleet picker's "Create New Fleet" (fleet.create). Always offered: the server decides.
// A new fleet's id, if the answer carries one, opens it; otherwise the list is asked again.
const createFleet = () => dialog('Create New Fleet', (close) => {
  const name = h('input', { class: 'input', type: 'text', required: true, placeholder: 'Enter fleet name...' });
  const status = h('div');
  const go = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Create Fleet' });
  const submit = async (event) => {
    event.preventDefault();
    go.disabled = true;
    try {
      const made = await api('fleet.create', {}, { fleet_name: name.value.trim() });
      close();
      if (typeof made?.fleet_id === 'string' && made.fleet_id) location.hash = `#/fleets/${encodeURIComponent(made.fleet_id)}`;
      else refresh();
    } catch (err) {
      status.replaceChildren(failure(err));
      go.disabled = false;
    }
  };
  return h('form', { class: 'form', onsubmit: submit },
    h('p', { text: 'This creates a new fleet in the dashboard. You can then hook it up to an actual game server.' }),
    h('label', { class: 'field' }, 'Fleet Name', name),
    status,
    h('footer', {}, h('button', { class: 'btn filled-surface', type: 'button', text: 'Cancel', onclick: close }), go));
});

export default async function home({ fresh }) {
  const onlineOnly = prefs.get('onlineFleets') === '1';
  // fleet.list names every public fleet; by default show only the ones this key can open.
  const mineOnly = prefs.get('myFleets') !== '0';
  const body = h('tbody');
  const status = h('p', { class: 'status', role: 'status' });
  const pages = h('div');
  const loading = loadingBar('Loading fleets');
  const firstPage = () => {
    page = 1;
    rerender();
  };
  show(
    h('h1', { class: 'h1', text: 'Welcome to the ' }, h('span', { class: 'gradient', text: 'Dashboard Suite' }), '!'),
    h('h4', { class: 'h4', text: 'Please choose a fleet:' }),
    h('div', { class: 'toolbar' },
      h('div', { class: 'toolbar' }, toggle('Only show online fleets', 'onlineFleets', firstPage),
        toggle('Only fleets this key can open', 'myFleets', firstPage, true)),
      h('div', { class: 'toolbar' },
        h('button', { class: 'btn ghost-primary', type: 'button', onclick: createFleet }, 'Create new Fleet', icon('plus')),
        refreshButton())),
    loading,
    h('table', { class: 'table interactive' },
      h('thead', {}, h('tr', {},
        h('th', { class: 'hide-sm', 'aria-label': 'Logo' }),
        h('th', { text: 'Fleet Name' }),
        h('th', { class: 'hide-sm', text: 'Online' }),
        h('th', { class: 'num', text: 'Player Count' }))),
      body),
    status,
    pages,
    // Plain statement of where data goes; the full account is in Settings > Your data.
    h('p', { class: 'privacy-note' }, icon('shield-lock-outline'),
      'Your API keys and settings stay on this computer, and your key is only ever sent to Orion Drift\'s API.',
      h('button', { type: 'button', text: 'Your data', onclick: () => invoke('settings_open', { section: 'data' }).catch(() => {}) })),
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
    pages.replaceWith(pager(page, Number(data?.page?.pages) || 1, (to) => {
      page = to;
      rerender();
    }));
    loading.remove();
    const fleets = list(data?.items).sort((a, b) => String(a.fleet_name ?? '').localeCompare(String(b.fleet_name ?? '')));
    const makeRow = (item) => {
      const stations = list(item.stations);
      const online = stations.some((station) => station.online);
      const players = stations.reduce((sum, station) => sum + (Number(station.player_count) || 0), 0);
      const href = `#/fleets/${encodeURIComponent(item.fleet_id)}`;
      return h('tr', { onclick: () => { location.hash = href; } },
        h('td', { class: 'hide-sm logo-cell' }, fleetLogo(item.fleet_id, 'fleet-logo', item.config?.logo)),
        h('td', {}, h('a', { class: 'h5', href, text: item.fleet_name ?? item.fleet_id })),
        h('td', { class: 'hide-sm' }, statusChip(online ? 'ok' : 'bad', online ? 'Online' : 'Offline')),
        h('td', { class: 'num h5', text: String(players) }));
    };
    // Each row shows as soon as its check answers, still in name order.
    // Rows are made on first show, so no logo is fetched for a fleet this key cannot open.
    // A row goes in before the next shown one, so rows already there (and focus) stay put.
    const rows = [];
    const showRow = (index) => {
      const next = rows.find((row, later) => row && later > index);
      body.insertBefore(rows[index] = makeRow(fleets[index]), next ?? null);
    };
    if (!mineOnly) fleets.forEach((_, index) => showRow(index));
    else {
      if (fleets.length) status.textContent = 'Checking which fleets this key can open…';
      await Promise.all(fleets.map((item, index) => canRead('fleet.get', { fleetId: item.fleet_id }).then((yes) => {
        if (yes && fresh()) showRow(index);
      })));
      if (!fresh()) return;
      status.textContent = '';
    }
    if (!rows.some(Boolean)) status.textContent = mineOnly ? 'This key cannot open any fleet on this page.' : 'No fleets available';
  } catch (err) {
    if (fresh()) status.replaceWith(failure(err));
  } finally {
    loading.remove();
  }
}
