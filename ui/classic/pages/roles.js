import { api, failure, h, list, loadingBar, refreshButton, show } from '../lib.js';
import { roleDialog } from './role-dialog.js';
import rolePage from './role-page.js';
import rolePlayers from './role-players.js';
import { button, cell, chips, heading, table } from './player-ui.js';

export default async function roles(context) {
  const { fleetId, base, rest, fresh } = context;
  if (rest[0] === 'players') return rolePlayers(context);
  if (rest.length === 1) return rolePage(context);
  if (rest.length) return show(failure('There is no such role page.'));
  show(heading('Manage Fleet Roles'), loadingBar('Loading roles'));
  try {
    const data = await api('roles.list', { fleetId });
    if (!fresh()) return;
    const rows = list(data?.roles);
    const body = h('div');
    const search = h('input', { class: 'input role-search', type: 'search', 'aria-label': 'Search roles',
      placeholder: 'Search roles...', oninput: draw });
    function draw() {
      const query = search.value.toLowerCase();
      const shown = rows.filter((role) => [role.role_name, role.role_description, ...list(role.permissions)]
        .some((value) => String(value ?? '').toLowerCase().includes(query)));
      body.replaceChildren(table(['Role', 'Description', 'Permissions'], shown.map((role) => {
        const href = `${base}/roles/${encodeURIComponent(role.role_id)}`;
        return h('tr', { class: 'role-row', onclick: (event) => {
          if (event.target.closest('a, button')) return;
          location.hash = href;
        } }, h('td', {}, h('a', { href, text: role.role_name })),
        cell(role.role_description), h('td', {}, chips(role.permissions)));
      })));
      if (!shown.length) body.append(h('p', { role: 'status', text: query ? 'No roles match' : 'No roles found.' }));
    }
    show(heading('Manage Fleet Roles'),
      h('p', { class: 'people-heading' }, 'Create and modify roles on this page. To add a role to a user, go to the ',
        h('a', { class: 'anchor', href: `${base}/players`, text: 'Players' }), ' page instead.'),
      h('p', { class: 'people-heading' }, 'To see all players with at least one role go to the ',
        h('a', { class: 'anchor', href: `${base}/roles/players`, text: 'Role Players' }), ' page.'),
      h('div', { class: 'toolbar' }, button('Create new Role +', () => roleDialog(context)),
        h('div', { class: 'toolbar' }, search, refreshButton())), body);
    draw();
  } catch (err) {
    if (fresh()) show(heading('Manage Fleet Roles'), failure(err));
  }
}
