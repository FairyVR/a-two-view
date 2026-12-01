import { ago, api, failure, h, list, loadingBar, pager, parseTime, refreshButton, show } from '../lib.js';
import detail from './player-detail.js';
import { addPlayersDialog } from './role-players.js';
import { button, cell, field, heading, playerLink, table } from './player-ui.js';

export default async function players(context) {
  const { fleetId, base, rest, fresh } = context;
  if (rest.length) return detail(context);
  let page = 1;
  let ticket = 0;
  const body = h('div');
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search for a user...' });
  const amount = h('select', { class: 'input', onchange: () => { page = 1; load(); } },
    ...[16, 32, 64, 128].map((n) => h('option', { value: n, text: n })));
  let query = new URLSearchParams(location.search).get('player') ?? '';
  search.value = query;
  const form = h('form', { class: 'people-search', onsubmit: (event) => {
    event.preventDefault(); query = search.value.trim(); page = 1; load();
  } }, field('Search for a user', search), h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Search' }));
  async function load() {
    const current = ++ticket;
    body.replaceChildren(loadingBar('Loading players'));
    try {
      const data = await api('player.listByFleet', {
        fleetId, include_roles: true, page_size: Number(amount.value), page, ...(query ? { search_string: query } : {}),
      });
      if (!fresh() || current !== ticket) return;
      const rows = list(data?.items);
      body.replaceChildren(...[table(['Name', 'Discord', 'Created', 'Currently Online'], rows.map((player) =>
        h('tr', {}, h('td', {}, playerLink(base, player)), cell(player.discord_id ?? 'Not Linked'), cell(ago(player.created)),
          h('td', {}, Date.now() - parseTime(player.last_login) < 120000
            ? h('span', { class: 'people-online', text: 'Online' }) : ago(player.last_login))))),
      h('p', { class: 'people-total', text: `Total ${rows.length}` }),
      !rows.length && h('p', { text: 'No players found.' }),
      pager(page, data?.page?.pages ?? 1, (next) => { page = next; load(); })].filter(Boolean));
    } catch (err) {
      if (fresh() && current === ticket) body.replaceChildren(failure(err));
    }
  }
  show(heading('Players'),
    h('p', { class: 'people-heading', text: 'This page shows all the players that have visited this fleet.' }),
    h('p', { class: 'people-heading' }, 'To see all players with at least one role go to the ',
      h('a', { class: 'anchor', href: `${base}/roles/players`, text: 'Role Players' }), ' page.'),
    form, h('div', { class: 'toolbar' }, h('span', { class: 'grow' }),
      button('Add Roles To Players +', () => addPlayersDialog(context)), refreshButton(load)), body,
    field('Players per page', amount));
  await load();
  if (!fresh()) return;
}
