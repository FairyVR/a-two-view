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
let keySignature = null;
const signature = (keys) => keys.map((key) => key.id).join(',');
export async function loadKeys() {
  const keys = await invoke('credentials_list');
  const wanted = prefs.get('credential');
  credentialId = keys.some((key) => key.id === wanted) ? wanted : keys[0]?.id ?? null;
  keySignature = signature(keys);
  return keys;
}
// Keys are added and removed in the app's key window, so look again when this window is
// focused or shown, and call `onChange` (which should call loadKeys) if the list changed.
export function watchKeys(onChange) {
  const check = () => {
    if (document.hidden || keySignature === null) return;
    invoke('credentials_list').then((keys) => { if (signature(keys) !== keySignature) onChange(); }, () => {});
  };
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
}
export function useKey(id) {
  credentialId = id;
  prefs.set('credential', id);
}

// An HTTP error rejects with `status`, and `refused` when the key lacks the permission
// (401 "Invalid Permissions"). Only `refused` may be used to hide anything.
// `key` pins the call to one credential, so an answer can't be filed under a key switched to meanwhile.
export async function api(endpointId, params, body, key = credentialId) {
  // invoke rejects with a plain string; make it an Error so callers can tell failure from data.
  const res = await invoke('endpoint_call', { endpointId, credentialId: key, params, body })
    .catch((err) => { throw err instanceof Error ? err : new Error(message(err)); });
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
const MAX_PAGES = 1000; // 64,000 fleets: past this the API is looping, not listing
export async function allFleets(key = credentialId) {
  const fleets = [];
  for (let page = 1; ; page++) {
    const data = await api('fleet.list', { include_config: true, include_stations: true, include_offline_fleets: true, page_size: 64, page }, undefined, key);
    fleets.push(...list(data?.items));
    if (page >= (Number(data?.page?.pages) || 1)) break;
    if (page >= MAX_PAGES) {
      toast(`The fleet list kept going past ${MAX_PAGES} pages; showing the first ${fleets.length} fleets.`, 'bad');
      break;
    }
  }
  return fleets;
}
// Runs `work` on each item, at most `limit` at once; the answers keep the items' order.
export async function pool(items, limit, work) {
  const answers = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next++; answers[index] = await work(items[index]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return answers;
}

// `maxAgeMs` reuses this key's fleet.get answers for that long, so starting a pack or opening
// a fleet list again does not call fleet.get for every public fleet each time. Fleets not
// asked about yet are always asked: only a 401 "Invalid Permissions" hides one.
const ACCESS_MS = 5 * 60_000;
const access = new Map(); // credentialId → { at, open: Map(fleetId → may open) }
export async function openableFleets(maxAgeMs = ACCESS_MS) {
  const key = credentialId;
  const fleets = await allFleets(key);
  const cached = access.get(key);
  const known = cached && Date.now() - cached.at < maxAgeMs ? cached : { at: Date.now(), open: new Map() };
  const open = new Map(known.open);
  const ask = fleets.filter((fleet) => !open.has(fleet.fleet_id));
  const answers = await pool(ask, 8, (fleet) => api('fleet.get', { fleetId: fleet.fleet_id }, undefined, key)
    .then(() => true, (err) => !err.refused));
  ask.forEach((fleet, index) => open.set(fleet.fleet_id, answers[index]));
  access.set(key, { at: known.at, open }); // every answer above came from `key`
  return fleets.filter((fleet) => open.get(fleet.fleet_id));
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

// The official dashboard restarts a station by setting config.manualResetTrigger to a new
// number, 1-1000 as text. Never the current one: an unchanged value restarts nothing.
export function restartValue(current, random = Math.random) {
  const now = Number(current);
  const known = current != null && current !== '' && Number.isInteger(now) && now >= 1 && now <= 1000;
  const pick = 1 + Math.floor(random() * (known ? 999 : 1000));
  return String(known && pick >= now ? pick + 1 : pick);
}

export const openSettings = () => invoke('settings_open');
export const manageKeys = () => invoke('credentials_manage');

// The additional options (settings window only). While off, hide hard-to-undo actions:
// delete fleet, move or delete station, restart.
export async function additionalOptions() {
  try { return !!(await invoke('settings_get')).additionalOptions; } catch { return false; }
}

// An in-page confirmation (window.confirm is not available in every webview). Resolves true
// only when the action button is pressed; Escape or Cancel resolve false. With `word`, the
// button stays disabled until that word is typed (classic's typed "confirm").
export function confirmBox(title, text, label = 'Confirm', danger = true, word = null) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'confirm' });
    const done = (yes) => { dialog.returnValue = yes ? 'yes' : 'no'; dialog.close(); };
    const go = h('button', { type: 'button', class: danger ? 'danger' : 'primary', text: label, disabled: !!word, onclick: () => done(true) });
    const typed = word && h('input', { type: 'text', autocomplete: 'off', 'aria-label': `Type ${word} to confirm`,
      oninput: () => { go.disabled = typed.value !== word; } });
    dialog.append(...[h('h2', { text: title }), h('p', { text }), typed && h('label', { class: 'field' }, `Type "${word}" to confirm`, typed),
      h('div', { class: 'confirm-actions' }, h('button', { type: 'button', text: 'Cancel', onclick: () => done(false) }), go)].filter(Boolean));
    dialog.addEventListener('close', () => { resolve(dialog.returnValue === 'yes'); dialog.remove(); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

// A short message in the corner: what a write did, or why it failed. Failures stay until
// dismissed and are read out at once (role=alert); successes go after 4 s.
let regions = null; // { ok, bad }: live regions must exist before a message lands in them
export function toast(text, kind = 'ok') {
  if (!regions) {
    let host = document.getElementById('toasts');
    if (!host) {
      host = h('div', { id: 'toasts' });
      document.body.append(host);
    }
    regions = { ok: h('div', { role: 'status', 'aria-live': 'polite' }), bad: h('div', { role: 'alert' }) };
    // Through the CSSOM: the content security policy blocks style attributes.
    for (const node of Object.values(regions)) if (node.style) Object.assign(node.style, { display: 'grid', gap: '.5rem' });
    host.append(regions.ok, regions.bad);
  }
  const bad = kind === 'bad';
  const node = h('div', { class: `toast ${kind}` }, text);
  if (bad) node.append(' ', h('button', { type: 'button', class: 'toast-close', 'aria-label': 'Dismiss', title: 'Dismiss', text: '×', onclick: () => node.remove() }));
  else setTimeout(() => node.remove(), 4000);
  regions[bad ? 'bad' : 'ok'].append(node);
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
  select.onchange = () => prefs.set('fleet', select.value); // a property, so calling again adds nothing
  return fleets;
}

// Pieces most pages draw.
export const loading = (label) => h('progress', { 'aria-label': label });
export const failure = (err) => h('p', { class: 'error', role: 'alert', text: err?.refused ? 'This key is not allowed to read this.' : message(err) });
export const card = (title, ...children) => h('section', { class: 'card' }, title && h('h3', { text: title }), ...children);
export const field = (label, input) => h('label', { class: 'field' }, label, input);
