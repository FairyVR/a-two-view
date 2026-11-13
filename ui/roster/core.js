// Small shared helpers. Each pack keeps its own copy so packs stay self-contained (ui/README.md).
export const { invoke } = window.__TAURI__.core;
export const $ = (id) => document.getElementById(id);
export const list = (value) => (Array.isArray(value) ? value : []);
export const message = (err) => String(err?.message ?? err);

// API data is untrusted: text always goes in as text, never as HTML.
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

// Preferences in this window's storage, namespaced by pack. Storage may be unavailable.
const pack = location.pathname.split('/').filter(Boolean)[0] ?? 'pack';
export const prefs = {
  get(key) { try { return localStorage.getItem(`${pack}.${key}`); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`${pack}.${key}`, value); } catch { /* not remembered */ } },
};

// Stored keys: the pack only ever sees an id and a label.
export let credentialId = null;
export async function loadKeys() {
  const keys = await invoke('credentials_list');
  const wanted = prefs.get('credential');
  credentialId = keys.some((key) => key.id === wanted) ? wanted : keys[0]?.id ?? null;
  return keys;
}
export function useKey(id) {
  credentialId = id;
  prefs.set('credential', id);
}

// An HTTP error rejects with `status`, and `refused` when the key lacks the permission
// (401 "Invalid Permissions"). Only `refused` may be used to hide anything.
export async function api(endpointId, params, body) {
  const res = await invoke('endpoint_call', { endpointId, credentialId, params, body });
  if (res.ok) return res.data;
  const data = res.data;
  const detail = data && typeof data === 'object' ? (data.detail ?? data.error_name ?? data) : data;
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
  const err = new Error(`The API answered ${res.status}: ${String(text).slice(0, 300)}`);
  err.status = res.status;
  err.refused = res.status === 401 && data?.error_name === 'Invalid Permissions';
  throw err;
}

// Every public fleet (with its stations), and which of them this key can open.
export async function allFleets() {
  const fleets = [];
  for (let page = 1; page <= 20; page++) {
    const data = await api('fleet.list', { include_config: true, include_stations: true, include_offline_fleets: true, page_size: 64, page });
    fleets.push(...list(data?.items));
    if (page >= (Number(data?.page?.pages) || 1)) break;
  }
  return fleets;
}
export async function openableFleets() {
  const fleets = await allFleets();
  const open = await Promise.all(fleets.map((fleet) => api('fleet.get', { fleetId: fleet.fleet_id })
    .then(() => true, (err) => !err.refused)));
  return fleets.filter((_, index) => open[index]);
}

// API times without a zone are UTC.
export const parseTime = (iso) =>
  (typeof iso === 'string' ? Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`) : NaN);
const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function ago(iso) {
  const time = parseTime(iso);
  if (Number.isNaN(time)) return '';
  const seconds = (time - Date.now()) / 1000;
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return RELATIVE.format(Math.round(seconds), 'second');
}

// A station's state, as the official dashboard words it.
export const stationState = (station) => (!station.online ? ['offline', 'Offline']
  : station.disabled ? ['hidden', 'Online, not visible in-game'] : ['online', 'Online']);

export const openSettings = () => invoke('settings_open');
export const manageKeys = () => invoke('credentials_manage');

// The additional options (settings window only). While off, hide hard-to-undo actions:
// delete fleet, move or delete station, restart.
export async function additionalOptions() {
  try { return !!(await invoke('settings_get')).additionalOptions; } catch { return false; }
}

// An in-page confirmation (window.confirm is not available in every webview). Resolves true
// only when the action button is pressed; Escape or Cancel resolve false.
export function confirmBox(title, text, label = 'Confirm', danger = true) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'confirm' });
    const done = (yes) => { dialog.returnValue = yes ? 'yes' : 'no'; dialog.close(); };
    dialog.append(h('h2', { text: title }), h('p', { text }), h('div', { class: 'confirm-actions' },
      h('button', { type: 'button', text: 'Cancel', onclick: () => done(false) }),
      h('button', { type: 'button', class: danger ? 'danger' : 'primary', text: label, onclick: () => done(true) })));
    dialog.addEventListener('close', () => { resolve(dialog.returnValue === 'yes'); dialog.remove(); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

// A short message in the corner: what a write did, or why it failed.
export function toast(text, kind = 'ok') {
  let host = document.getElementById('toasts');
  if (!host) {
    host = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  const node = h('div', { class: `toast ${kind}`, text });
  host.append(node);
  setTimeout(() => node.remove(), kind === 'bad' ? 8000 : 4000);
}

// Runs a write with its button disabled; reports the outcome as a toast. Returns the answer,
// or undefined when it failed.
export async function act(button, work, done) {
  if (button) button.disabled = true;
  try {
    const result = await work();
    if (done) toast(done);
    return result ?? true;
  } catch (err) {
    toast(message(err), 'bad');
    return undefined;
  } finally { if (button) button.disabled = false; }
}

// Fills a <select> with the fleets this key can open and remembers the pick.
export async function fillFleets(select) {
  const fleets = await openableFleets();
  select.replaceChildren(...fleets.map((fleet) => h('option', { value: fleet.fleet_id, text: fleet.fleet_name ?? fleet.fleet_id })));
  const wanted = prefs.get('fleet');
  if (fleets.some((fleet) => fleet.fleet_id === wanted)) select.value = wanted;
  select.addEventListener('change', () => prefs.set('fleet', select.value));
  return fleets;
}
