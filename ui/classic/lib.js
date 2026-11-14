// Shared pieces for every classic page: DOM building, API calls and the common widgets.
export const { invoke } = window.__TAURI__.core;
export const $ = (id) => document.getElementById(id);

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
export const icon = (name) => h('span', { class: `icon i-${name}`, 'aria-hidden': 'true' });
export const list = (value) => (Array.isArray(value) ? value : []);
export const message = (err) => String(err?.message ?? err);

// Small preferences. Storage can be unavailable, and the page must still work without it.
export const prefs = {
  get(key) {
    try { return localStorage.getItem(`classic.${key}`); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(`classic.${key}`, value); } catch { /* not remembered */ }
  },
};

// Speed: every API call is a round trip of about 100 ms, and pages ask for the same things
// again and again. So a read's answer is reused for a minute, in this window's memory only.
// Any write forgets them; so do the refresh button and switching key (forgetAnswers).
const FRESH_MS = 60_000;
const methods = new Map(); // endpoint id → HTTP method, from the registry
export async function loadMethods() {
  for (const endpoint of await invoke('registry_list')) methods.set(endpoint.id, endpoint.method);
}
const answers = new Map();
let cleared = 0; // bumped whenever `answers` is emptied, so a read asked before is not kept

// Calls one registry endpoint with the selected key. Resolves with the API's data, and
// rejects with a readable message on any failure, including HTTP errors.
export async function api(endpointId, params, body) {
  const credentialId = $('credential').value || null;
  const read = methods.get(endpointId) === 'GET';
  const key = read && JSON.stringify([credentialId, endpointId, params]);
  const kept = key && answers.get(key);
  if (kept && Date.now() - kept.at < FRESH_MS) return structuredClone(await kept.answer);
  const answer = invoke('endpoint_call', { endpointId, credentialId, params, body }).then((res) => {
    if (res.ok) return res.data;
    const data = res.data;
    const detail = data && typeof data === 'object' ? (data.detail ?? data.error_name ?? data) : data;
    const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
    throw new Error(`The API answered ${res.status}: ${text.slice(0, 300)}`);
  });
  if (!key) {
    // A write may change any answer, so none is reused after it (even after a failed one).
    try { return structuredClone(await answer); } finally { answers.clear(); cleared += 1; }
  }
  answers.set(key, { at: Date.now(), answer });
  answer.catch(() => answers.delete(key)); // failures are never reused
  return structuredClone(await answer);
}

// Whether this key may read with one endpoint. Only a 401 "Invalid Permissions" counts as no:
// any other failure leaves the section visible, and the server answers when it is opened.
// Answers are also saved on this computer (the app's local storage, for an hour), so the
// app opens without asking dozens of them again. Refresh or a key change forgets them.
const ACCESS_KEY = 'classic.access';
const ACCESS_MS = 3_600_000;
const access = new Map();
let generation = 0; // bumped by forgetAnswers, so an answer asked for before it is not saved
const saved = (() => {
  try {
    const kept = JSON.parse(localStorage.getItem(ACCESS_KEY) ?? 'null');
    return kept && Date.now() - kept.at < ACCESS_MS ? kept : { at: Date.now(), results: {} };
  } catch { return { at: Date.now(), results: {} }; }
})();
const save = () => {
  try { localStorage.setItem(ACCESS_KEY, JSON.stringify(saved)); } catch { /* not remembered */ }
};
export function canRead(endpointId, params) {
  if (Date.now() - saved.at >= ACCESS_MS) forgetAnswers(); // the hour is up, also while open
  const credentialId = $('credential').value || null;
  const key = JSON.stringify([credentialId, endpointId, params]);
  if (!access.has(key)) {
    if (key in saved.results) access.set(key, Promise.resolve(saved.results[key]));
    else {
      const asked = generation;
      const askedClear = cleared;
      access.set(key, invoke('endpoint_call', { endpointId, credentialId, params }).then((res) => {
        const allowed = !(res.status === 401 && res.data?.error_name === 'Invalid Permissions');
        if (asked === generation) {
          saved.results[key] = allowed;
          save();
        }
        // The answer is the same read api() makes (same key), so opening the fleet reuses it.
        if (res.ok && askedClear === cleared) answers.set(key, { at: Date.now(), answer: Promise.resolve(res.data) });
        return allowed;
      }, () => true));
    }
  }
  return access.get(key);
}
// Forgets every kept answer: reads, access checks, and the saved access checks.
export function forgetAnswers() {
  generation += 1;
  answers.clear();
  cleared += 1;
  access.clear();
  saved.at = Date.now();
  saved.results = {};
  save();
}

// The read each fleet tab needs. As on the official site, a tab the key cannot read is not
// shown; here that is learned by asking, since an API key's scopes cannot be looked up.
// Admin Settings holds only writes, so no read of its own can vouch for it; it shows only
// when every read below is allowed (the owner's choice: `admin` grants all of them, and any
// refused read proves the key is not admin).
const TAB_READS = {
  stations: [['fleet.stations', { page_size: 1 }]],
  customization: [['fleet.config.get', {}]],
  players: [['player.listByFleet', { page_size: 1 }]],
  roles: [['roles.list', {}]],
  events: [['fleetEvents.list', { limit: 1 }]],
  'server-events': [['events.fleet', { page_size: 1 }]],
  moderation: [['reports.list', { limit: 1 }], ['moderation.bans', {}]], // either one is enough
};

// The fleet tabs to hide: those whose reads were all refused, and Admin Settings unless
// every read was allowed.
export async function fleetRefused(fleetId) {
  const entries = await Promise.all(Object.entries(TAB_READS).map(async ([slug, reads]) => {
    const answers = await Promise.all(reads.map(([id, params]) => canRead(id, { fleetId, ...params })));
    return [slug, answers.some(Boolean), answers.every(Boolean)];
  }));
  const hidden = new Set(entries.filter(([, any]) => !any).map(([slug]) => slug));
  if (!entries.every(([, , all]) => all)) hidden.add('admin-settings');
  return hidden;
}

// Runs `work` on each item, at most `limit` at once; the answers keep the items' order.
export async function pool(items, limit, work) {
  const answers = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next++; answers[index] = await work(items[index]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return answers;
}

// Every fleet this key can open. fleet.list names every public fleet, so each is tried.
// `truncated` is set on the result when the list went past MAX_PAGES (show a note).
const MAX_PAGES = 1000; // 64,000 fleets: past this the API is looping, not listing
export async function openableFleets() {
  const fleets = [];
  let truncated = false;
  for (let page = 1; ; page++) {
    const data = await api('fleet.list', { include_config: true, include_stations: true, include_offline_fleets: true, page_size: 64, page });
    fleets.push(...list(data?.items));
    if (page >= (Number(data?.page?.pages) || 1)) break;
    if (page >= MAX_PAGES) { truncated = true; break; }
  }
  const open = await pool(fleets, 8, (item) => canRead('fleet.get', { fleetId: item.fleet_id }));
  return Object.assign(fleets.filter((_, index) => open[index]), { truncated });
}

// The official dashboard restarts a station by setting config.manualResetTrigger to a new
// number, 1-1000 as text. Never the current one: an unchanged value restarts nothing.
export function restartValue(current) {
  const now = Number(current);
  const known = current != null && current !== '' && Number.isInteger(now) && now >= 1 && now <= 1000;
  const pick = 1 + Math.floor(Math.random() * (known ? 999 : 1000));
  return String(known && pick >= now ? pick + 1 : pick);
}

// Draw the current page again. `refresh` also drops the cached fleet, so it is fetched anew.
export const rerender = () => window.dispatchEvent(new Event('classic:rerender'));
export const refresh = () => window.dispatchEvent(new Event('classic:refresh'));

export const show = (...nodes) => $('page').replaceChildren(h('div', { class: 'container' }, ...nodes));
export const failure = (err) => h('p', { class: 'status bad', role: 'alert', text: message(err) });
export const loadingBar = (label) => h('progress', { 'aria-label': label });
// A fleet's logo, fetched by the app (packs may not load remote images). Empty until it arrives.
// `address` is the fleet's config.logo: each fleet and address is asked for once (again after a failure).
const logos = new Map(); // [fleetId, address] → promise of a data: URL or null
export function fleetLogo(fleetId, className, address = '') {
  const img = h('img', { class: className, alt: '', hidden: true });
  const key = JSON.stringify([fleetId, address]);
  // No picture for a named address means the fetch failed, so that is asked again next time.
  const forget = () => logos.delete(key);
  if (!logos.has(key)) {
    logos.set(key, invoke('fleet_logo', { fleetId }).then((src) => { if (!src && address) forget(); return src; },
      (err) => { forget(); throw err; }));
  }
  logos.get(key).then((src) => {
    if (typeof src === 'string' && src.startsWith('data:image/')) {
      img.src = src;
      img.hidden = false;
    }
  }, () => {});
  return img;
}
// App settings the pages need, filled in at start-up. `additionalOptions` shows actions that
// are hard to undo; it is off unless the user turns it on in the app's settings window.
export const appSettings = { additionalOptions: false };

export const manageKeys = () => invoke('credentials_manage').catch((err) => show(failure(err)));
export const openDashboard = () => invoke('dashboard_open').catch((err) => show(failure(err)));

export function notBuilt(title) {
  show(
    h('div', { class: 'h3', text: title }),
    h('p', { class: 'status', text: `${title} is not built in A-Two-View yet. It is available in the official dashboard.` }),
    h('p', {}, h('button', { class: 'btn ghost-primary', type: 'button', text: 'Open the official dashboard', onclick: openDashboard })),
  );
}

// A remembered on/off switch, off until first changed unless `start` is true. Changing it
// redraws the page unless `onchange` is given.
export function toggle(label, key, onchange = rerender, start = false) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  const saved = prefs.get(key);
  input.checked = saved === null ? start : saved === '1';
  input.addEventListener('change', () => {
    prefs.set(key, input.checked ? '1' : '0');
    onchange(input.checked);
  });
  return h('label', { class: 'toggle' }, input, label);
}

// Every refresh button asks the server again: kept answers and access checks are forgotten first.
export const refreshButton = (onclick = refresh) =>
  h('button', { class: 'btn filled-surface', type: 'button', 'aria-label': 'Refresh', title: 'Refresh',
    onclick: () => { forgetAnswers(); onclick(); } }, icon('refresh'));

// The official dashboard shows status as a blank coloured chip. The label keeps it from
// being colour-only.
export const statusChip = (kind, label, text = ' ') =>
  h('span', { class: `chip ${kind}`, role: 'img', title: label, 'aria-label': label, text });

// Previous / "Page 2 of 5" / Next. `go(page)` is called with the page to show.
export function pager(page, pages, go) {
  const node = h('div', { class: 'pager' });
  if (pages <= 1) return node;
  const previous = h('button', { class: 'btn btn-sm filled-surface', type: 'button', text: 'Previous', onclick: () => go(page - 1) });
  const next = h('button', { class: 'btn btn-sm filled-surface', type: 'button', text: 'Next', onclick: () => go(page + 1) });
  previous.disabled = page <= 1;
  next.disabled = page >= pages;
  node.append(previous, `Page ${page} of ${pages}`, next);
  return node;
}

// One link in a tab strip.
export const tab = (href, selected, ...children) =>
  h('a', { class: 'tab', href, 'aria-current': selected ? 'page' : null }, ...children);

// The second tab strip, under the fleet's: for the station, event and moderation sections.
// It is emptied on every navigation, so a page that wants it sets it each time it draws.
export function subtabs(...tabs) {
  const shown = tabs.filter(Boolean); // a hidden tab is passed as false
  $('subtabs').replaceChildren(...shown);
  $('subtabs').hidden = !shown.length;
}

// A modal dialog. `build(close)` returns what goes under the title. Escape closes it.
export function dialog(title, build) {
  const node = h('dialog', { class: 'modal' });
  const heading = h('h2', { class: 'h3', text: title, id: `dialog-${Date.now()}` });
  node.setAttribute('aria-labelledby', heading.id);
  node.append(heading, ...[build(() => node.close())].flat());
  node.addEventListener('close', () => node.remove());
  document.body.append(node);
  node.showModal();
  return node;
}

// Asks before a change that cannot be undone. With `word`, the user must type it first,
// as the official dashboard does for its most dangerous actions.
export function confirmDialog(title, text, action, { word, label = 'Confirm' } = {}) {
  dialog(title, (close) => {
    const status = h('div');
    const typed = word && h('input', { class: 'input', type: 'text', autocomplete: 'off', 'aria-label': `Type ${word} to confirm` });
    const go = h('button', { class: 'btn filled-error', type: 'submit', text: label });
    if (typed) {
      go.disabled = true;
      typed.addEventListener('input', () => { go.disabled = typed.value !== word; });
    }
    const submit = async (event) => {
      event.preventDefault();
      go.disabled = true;
      try {
        await action();
        close();
      } catch (err) {
        status.replaceChildren(failure(err));
        go.disabled = false;
      }
    };
    return h('form', { class: 'form', onsubmit: submit },
      h('p', { text: text }),
      typed && h('label', { class: 'field' }, `Type "${word}" to confirm`, typed),
      status,
      h('footer', {}, h('button', { class: 'btn filled-surface', type: 'button', text: 'Cancel', onclick: close }), go));
  });
}

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
// The API sends UTC times, some without a zone suffix. Returns NaN if it is not a time.
export const parseTime = (iso) =>
  (typeof iso === 'string' ? Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`) : NaN);
export function ago(iso) {
  const time = parseTime(iso);
  if (Number.isNaN(time)) return '';
  const seconds = (time - Date.now()) / 1000;
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return RELATIVE.format(Math.round(seconds), 'second');
}
export function dateTime(iso) {
  const time = parseTime(iso);
  return Number.isNaN(time) ? '' : new Date(time).toLocaleString();
}
