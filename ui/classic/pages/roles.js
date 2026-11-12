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
    show(heading('Manage Fleet Roles'),
      h('p', { class: 'people-heading' }, 'Create and modify roles on this page. To add a role to a user, go to the ',
        h('a', { class: 'anchor', href: `${base}/players`, text: 'Players' }), ' page instead.'),
      h('p', { class: 'people-heading' }, 'To see all players with at least one role go to the ',
        h('a', { class: 'anchor', href: `${base}/roles/players`, text: 'Role Players' }), ' page.'),
      h('div', { class: 'toolbar' }, button('Create new Role +', () => roleDialog(context)), refreshButton()),
      table(['Role', 'Description', 'Permissions'], rows.map((role) => h('tr', {},
        h('td', {}, h('a', { href: `${base}/roles/${encodeURIComponent(role.role_id)}`, text: role.role_name })),
        cell(role.role_description), h('td', {}, chips(role.permissions))))),
      !rows.length && h('p', { text: 'No roles found.' }));
  } catch (err) {
    if (fresh()) show(heading('Manage Fleet Roles'), failure(err));
  }
}
