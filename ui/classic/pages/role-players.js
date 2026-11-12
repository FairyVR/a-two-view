import { api, failure, h, list, loadingBar, refreshButton, rerender, show } from '../lib.js';
import { assign, button, cell, chips, field, heading, nameSearch, peopleDialog, playerLink, table } from './player-ui.js';

export default async function rolePlayers({ fleetId, base, fresh }) {
  show(heading('Users with Roles on this Fleet'), loadingBar('Loading role players'));
  try {
    const data = await api('roles.list', { fleetId });
    if (!fresh()) return;
    const roles = list(data?.roles);
    const groups = await Promise.all(roles.map((role) => api('roles.members', { fleetId, roleId: role.role_id })));
    if (!fresh()) return;
    const users = new Map();
    groups.forEach((group, index) => {
      for (const player of list(group?.users)) {
        if (!users.has(player.user_id)) users.set(player.user_id, { ...player, roles: [] });
        users.get(player.user_id).roles.push(roles[index].role_name);
      }
    });
    const body = h('div');
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search for a user...', oninput: draw });
    function draw() {
      const shown = [...users.values()].filter((p) => String(p.username).toLowerCase().includes(search.value.toLowerCase()));
      body.replaceChildren(...[table(['Name', 'Roles'], shown.map((p) =>
        h('tr', {}, h('td', {}, playerLink(base, p)), h('td', {}, chips(p.roles))))),
      !shown.length && h('p', { text: 'No players found.' })].filter(Boolean));
    }
    show(heading('Users with Roles on this Fleet'), h('p', { class: 'people-heading',
      text: "Click on a player to go to the player's fleet page. They may not have a page if they have never joined the fleet.",
    }), h('div', { class: 'people-search' }, field('Search for a user', search)),
    h('div', { class: 'toolbar' }, h('span', { class: 'grow' }), refreshButton()), body);
    draw();
  } catch (err) {
    if (fresh()) show(heading('Users with Roles on this Fleet'), failure(err));
  }
}

export function addPlayersDialog({ fleetId, fresh }, selectedRole) {
  peopleDialog('Add Players to Role', fresh, (close, alive) => {
    const status = h('div', { role: 'status' });
    const results = h('div');
    const select = h('select', { class: 'input', 'aria-label': 'Pick role to add' },
      h('option', { value: '', text: '-- Select a role --' }));
    const bulk = h('textarea', { class: 'input', rows: 5,
      placeholder: 'Enter a list of usernames separated by a comma or newline...' });
    const controls = h('fieldset', { class: 'form people-controls' });
    let changed = false;
    let busy = false;
    async function add(names) {
      if (busy || !alive()) return;
      if (!select.value) { status.replaceChildren(failure('Select a role first.')); return; }
      const roleId = select.value;
      busy = true;
      controls.disabled = true;
      status.replaceChildren(loadingBar('Adding players'));
      const rows = [];
      for (const username of [...new Set(names.map((name) => name.trim()).filter(Boolean))]) {
        try {
          await assign(fleetId, { username }, roleId);
          if (!alive()) return;
          changed = true;
          rows.push(h('tr', {}, cell(rows.length + 1), cell(username), cell('Added')));
        } catch (err) {
          if (!alive()) return;
          rows.push(h('tr', {}, cell(rows.length + 1), cell(username), h('td', {}, failure(err))));
        }
        results.replaceChildren(table(['', 'Username', 'Success'], rows));
      }
      status.replaceChildren();
      controls.disabled = false;
      busy = false;
    }
    const single = h('div', { class: 'form' }, nameSearch('player.search', alive, (p) => add([p.username])));
    const pasted = h('div', { class: 'form' }, field('Bulk Add', bulk),
      button('Add +', () => add(bulk.value.split(/[\n,]/))));
    pasted.hidden = true;
    controls.append(field('Pick role to add:', select), h('div', { class: 'toolbar' },
      button('Search for players', () => { single.hidden = false; pasted.hidden = true; }),
      button('Bulk Add', () => { single.hidden = true; pasted.hidden = false; })), single, pasted);
    async function load() {
      try {
        const data = await api('roles.list', { fleetId });
        if (!alive()) return;
        select.append(...list(data?.roles).map((r) => h('option', { value: r.role_id, text: r.role_name })));
        if (selectedRole) select.value = selectedRole;
      } catch (err) {
        if (alive()) status.replaceChildren(failure(err));
      }
    }
    load();
    return h('div', { class: 'form' }, controls, status, results,
      h('footer', {}, button('Close', () => { close(); if (changed && fresh()) rerender(); }, 'filled-surface')));
  });
}
