const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

// API data is untrusted: always textContent, never innerHTML.
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function loadPacks() {
  const [packs, settings] = await Promise.all([invoke('ui_packs_list'), invoke('settings_get')]);
  $('pack').replaceChildren(
    ...packs.map((pack) => {
      const option = el('option', pack.name);
      option.value = pack.id;
      option.selected = pack.id === settings.uiPack;
      return option;
    }),
  );
}

let shownForKeys = null;

// Reloads only when the set of stored keys changed, so refocusing the window is free.
async function loadFleets() {
  const status = $('status');
  try {
    const keys = await invoke('credentials_list');
    const signature = keys.map((key) => key.id).join(',');
    if (signature === shownForKeys) return;
    shownForKeys = signature;

    $('fleets').replaceChildren();
    if (!keys.length) {
      status.textContent = 'No API key yet. Choose "API keys" to add one.';
      return;
    }
    status.textContent = 'Loading fleets…';
    const res = await invoke('endpoint_call', {
      endpointId: 'fleet.list',
      params: { include_stations: true, page_size: 32 },
    });
    if (!res.ok) {
      shownForKeys = null; // try again on the next focus
      const detail = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
      status.textContent = `The API answered ${res.status}: ${detail.slice(0, 300)}`;
      return;
    }
    const fleets = Array.isArray(res.data?.items) ? res.data.items : [];
    status.textContent = `${fleets.length} fleet${fleets.length === 1 ? '' : 's'}`;
    for (const fleet of fleets) {
      const stations = Array.isArray(fleet.stations) ? fleet.stations : [];
      const online = stations.filter((station) => station.online).length;
      const item = el('li');
      item.append(
        el('strong', fleet.fleet_name ?? fleet.fleet_id ?? 'Unnamed fleet'),
        el('span', `${stations.length} stations, `),
        el('span', `${online} online`, online ? 'online' : ''),
      );
      $('fleets').append(item);
    }
  } catch (err) {
    shownForKeys = null;
    status.textContent = String(err);
  }
}

const report = (err) => { $('status').textContent = String(err); };
$('dashboard').addEventListener('click', () => invoke('dashboard_open').catch(report));
$('keys').addEventListener('click', () => invoke('credentials_manage').catch(report));
$('pack').addEventListener('change', (e) => invoke('settings_update', { patch: { uiPack: e.target.value } }).catch(report));
window.addEventListener('focus', loadFleets);

loadPacks().catch(report);
loadFleets();
