import { ago, api, failure, h, list, loadingBar, pager, parseTime, refreshButton, show } from '../lib.js';
import detail from './player-detail.js';
import { indexPlayerRoles } from './player-role-index.js';
import { addPlayersDialog } from './role-players.js';
import { button, cell, field, heading, playerLink, table } from './player-ui.js';

export default async function players(context) {
  const { fleetId, base, rest, fresh } = context;
  if (rest.length) return detail(context);
  let page = 1;
  let ticket = 0;
  let roleTicket = 0;
  let indexedRoles;
  const body = h('div');
  const roleStatus = h('div', { role: 'status' });
  const roleFilter = h('select', { class: 'input', disabled: true, onchange: () => { page = 1; load(); } },
    h('option', { value: '', text: 'All players' }));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search for a user...' });
  const amount = h('select', { class: 'input', onchange: () => { page = 1; load(); } },
    ...[16, 32, 64, 128].map((n) => h('option', { value: n, text: n })));
  let query = new URLSearchParams(location.search).get('player') ?? '';
  search.value = query;
  const form = h('form', { class: 'people-search', onsubmit: (event) => {
    event.preventDefault(); query = search.value.trim(); page = 1; load();
  } }, field('Search for a user', search), h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Search' }));
  function showRoles(roles) {
    const selected = roleFilter.value;
    roleFilter.replaceChildren(h('option', { value: '', text: 'All players' }),
      ...roles.sort((a, b) => a.role_name.localeCompare(b.role_name))
        .map((role) => h('option', { value: role.role_id, text: role.role_name })));
    roleFilter.value = roles.some((role) => role.role_id === selected) ? selected : '';
    if (roleFilter.value !== selected) page = 1;
    roleFilter.disabled = roles.length === 0;
  }
  async function buildRoleIndex() {
    const current = ++roleTicket;
    const active = () => fresh() && current === roleTicket;
    roleStatus.replaceChildren(loadingBar('Reading player roles'));
    try {
      const roles = await indexPlayerRoles(fleetId, active, (page, pages) => {
        roleStatus.replaceChildren(loadingBar(`Indexed player pages ${page} of ${pages}`));
      });
      if (!active()) return;
      indexedRoles = roles;
      showRoles([...roles.values()]);
      roleStatus.replaceChildren(h('p', { text: roles.size
        ? 'Indexed roles cover players who have visited this fleet.'
        : 'No role assignments were found among fleet visitors.' }));
      load();
    } catch (err) {
      if (active()) roleStatus.replaceChildren(h('p', { text: 'Could not index player roles.' }), failure(err),
        button('Retry player role index', buildRoleIndex));
    }
  }
  async function loadRoles() {
    const current = ++roleTicket;
    roleFilter.disabled = true;
    roleStatus.replaceChildren();
    try {
      const data = await api('roles.list', { fleetId });
      if (!fresh() || current !== roleTicket) return;
      indexedRoles = undefined;
      showRoles(list(data?.roles));
    } catch (err) {
      if (fresh() && current === roleTicket) {
        indexedRoles = undefined;
        showRoles([]);
        roleStatus.replaceChildren(h('p', { text: 'Could not load fleet roles.' }), failure(err),
          button('Index roles from players', buildRoleIndex));
      }
    } finally {
      if (fresh() && current === roleTicket) roleFilter.disabled = roleFilter.options.length === 1;
    }
    return current === roleTicket && fresh();
  }
  async function load() {
    const current = ++ticket;
    const roleId = roleFilter.value;
    const pageSize = Number(amount.value);
    body.replaceChildren(loadingBar('Loading players'));
    try {
      const data = roleId ? (indexedRoles
        ? { users: [...indexedRoles.get(roleId).members.values()] }
        : await api('roles.members', { fleetId, roleId }))
        : await api('player.listByFleet', {
          fleetId, include_roles: true, page_size: pageSize, page, ...(query ? { search_string: query } : {}),
        });
      if (!fresh() || current !== ticket) return;
      const needle = query.toLowerCase();
      const matches = roleId ? list(data?.users).filter((player) =>
        (player.username ?? player.user_id).toLowerCase().includes(needle)) : list(data?.items);
      const pages = roleId ? Math.max(1, Math.ceil(matches.length / pageSize)) : data?.page?.pages ?? 1;
      if (roleId) page = Math.min(page, pages);
      const rows = roleId ? matches.slice((page - 1) * pageSize, page * pageSize) : matches;
      body.replaceChildren(...[table(['Name', 'Discord', 'Created', 'Currently Online'], rows.map((player) => {
        const link = playerLink(base, player);
        return h('tr', { class: 'player-row', onclick: (event) => {
          if (!event.target.closest('a') && !window.getSelection()?.toString()) location.hash = link.hash;
        } }, h('td', {}, link), cell(player.discord_id ?? 'Not Linked'), cell(ago(player.created)),
          h('td', {}, Date.now() - parseTime(player.last_login) < 120000
            ? h('span', { class: 'people-online', text: 'Online' }) : ago(player.last_login)));
      })),
      h('p', { class: 'people-total', text: `Total ${matches.length}` }),
      !rows.length && h('p', { text: 'No players found.' }),
      pager(page, pages, (next) => { page = next; load(); })].filter(Boolean));
    } catch (err) {
      if (fresh() && current === ticket) body.replaceChildren(failure(err));
    }
  }
  show(heading('Players'),
    h('p', { class: 'people-heading', text: 'Browse fleet visitors or filter by role to see everyone assigned to that role.' }),
    h('p', { class: 'people-heading' }, 'To see all players with at least one role go to the ',
      h('a', { class: 'anchor', href: `${base}/roles/players`, text: 'Role Players' }), ' page.'),
    form, h('div', { class: 'toolbar' }, field('Filter by role', roleFilter), h('span', { class: 'grow' }),
      button('Add Roles To Players +', () => addPlayersDialog(context)), refreshButton(async () => {
        if (indexedRoles) {
          await buildRoleIndex();
          return;
        }
        if (await loadRoles()) load();
      })), roleStatus, body,
    field('Players per page', amount));
  await Promise.all([loadRoles(), load()]);
}
