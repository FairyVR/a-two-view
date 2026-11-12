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

// Calls one registry endpoint with the selected key. Resolves with the API's data, and
// rejects with a readable message on any failure, including HTTP errors.
export async function api(endpointId, params, body) {
  const res = await invoke('endpoint_call', {
    endpointId,
    credentialId: $('credential').value || null,
    params,
    body,
  });
  if (res.ok) return res.data;
  const data = res.data;
  const detail = data && typeof data === 'object' ? (data.detail ?? data.error_name ?? data) : data;
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
  throw new Error(`The API answered ${res.status}: ${text.slice(0, 300)}`);
}

// Draw the current page again. `refresh` also drops the cached fleet, so it is fetched anew.
export const rerender = () => window.dispatchEvent(new Event('classic:rerender'));
export const refresh = () => window.dispatchEvent(new Event('classic:refresh'));

export const show = (...nodes) => $('page').replaceChildren(h('div', { class: 'container' }, ...nodes));
export const failure = (err) => h('p', { class: 'status bad', role: 'alert', text: message(err) });
export const loadingBar = (label) => h('progress', { 'aria-label': label });
export const manageKeys = () => invoke('credentials_manage').catch((err) => show(failure(err)));
export const openDashboard = () => invoke('dashboard_open').catch((err) => show(failure(err)));

export function notBuilt(title) {
  show(
    h('div', { class: 'h3', text: title }),
    h('p', { class: 'status', text: `${title} is not built in A-Two-View yet. It is available in the official dashboard.` }),
    h('p', {}, h('button', { class: 'btn ghost-primary', type: 'button', text: 'Open the official dashboard', onclick: openDashboard })),
  );
}

// A remembered on/off switch. Changing it redraws the page unless `onchange` is given.
export function toggle(label, key, onchange = rerender) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  input.checked = prefs.get(key) === '1';
  input.addEventListener('change', () => {
    prefs.set(key, input.checked ? '1' : '0');
    onchange(input.checked);
  });
  return h('label', { class: 'toggle' }, input, label);
}

export const refreshButton = (onclick = refresh) =>
  h('button', { class: 'btn filled-surface', type: 'button', 'aria-label': 'Refresh', title: 'Refresh', onclick }, icon('refresh'));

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
  $('subtabs').replaceChildren(...tabs);
  $('subtabs').hidden = !tabs.length;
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
    const status = h('p', { class: 'status', role: 'status' });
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
        status.replaceWith(failure(err));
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
