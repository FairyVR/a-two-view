// Small helpers shared only by the people pages and their dialogs.
import { api, confirmDialog, dialog, failure, h, list } from '../lib.js';

export const button = (text, onclick, kind = 'ghost-primary') =>
  h('button', { class: `btn ${kind}`, type: 'button', text, onclick });
export const field = (text, input) => h('label', { class: 'field' }, text, input);
export const chips = (values) => h('div', { class: 'people-chips' },
  ...list(values).map((text) => h('span', { class: 'chip plain', text })));
export const heading = (text) => h('h1', { class: 'h1 people-heading', text });
export function table(columns, rows) {
  return h('div', { class: 'people-table' }, h('table', { class: 'table interactive' },
    h('thead', {}, h('tr', {}, ...columns.map((text) => h('th', { scope: 'col', text })))),
    h('tbody', {}, ...rows)));
}
export const cell = (text) => h('td', { text: text ?? '' });
export const playerLink = (base, player) => h('a', {
  href: `${base}/players/${encodeURIComponent(player.user_id)}`, text: player.username ?? player.user_id,
});

// Dialogs belong to the page that opened them. Also invalidate work when Escape closes one.
function watchDialog(node, onClose = () => {}) {
  const events = ['hashchange', 'classic:rerender', 'classic:refresh'];
  const dismiss = () => node.close();
  for (const event of events) window.addEventListener(event, dismiss);
  node.addEventListener('close', () => {
    onClose();
    for (const event of events) window.removeEventListener(event, dismiss);
  });
}

export function peopleDialog(title, fresh, build) {
  let open = true;
  const alive = () => open && fresh();
  const node = dialog(title, (close) => build(() => { open = false; close(); }, alive));
  watchDialog(node, () => { open = false; });
  return node;
}

export async function assign(fleetId, player, roleId) {
  if (!player.username) return api('roles.assignById', { fleetId, userId: player.user_id, roleId });
  const result = await api('roles.assign', { fleetId }, {
    username: player.username, role_id: roleId, expires_hours: 0,
  });
  if (result?.user_exists === false) throw new Error(`User not found: ${player.username}`);
  if (result?.success !== true) throw new Error(`Role assignment failed: ${player.username}`);
  return result;
}

export function confirmChange(title, text, action, fresh, admin = false) {
  confirmDialog(title, text, async () => {
    if (!fresh()) return;
    await action();
  }, { word: admin ? 'confirm' : undefined });
  // The shared confirmation helper appends its dialog synchronously but does not return it.
  watchDialog(document.body.lastElementChild);
}

export function nameSearch(endpoint, fresh, onSelect) {
  const results = h('div', { class: 'people-results' });
  const status = h('div', { role: 'status' });
  let ticket = 0;
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Search for a user...', oninput: async () => {
    const current = ++ticket;
    const query = input.value.trim();
    results.replaceChildren();
    status.replaceChildren();
    if (query.length < 2) return;
    try {
      const data = await api(endpoint, endpoint === 'user.search' ? { search_string: query } : { username: query, limit: 5 });
      if (!fresh() || current !== ticket) return;
      results.replaceChildren(...list(data?.items).slice(0, 5).map((item) => {
        const player = typeof item === 'string' ? { username: item } : item;
        return button(player.username ?? player.display_name ?? player.user_id, () => onSelect(player));
      }));
    } catch (err) {
      if (fresh() && current === ticket) status.replaceChildren(failure(err));
    }
  } });
  return h('div', { class: 'form' }, field('Search for players', input), results, status);
}
