import { api, failure, h, list, loadingBar, refreshButton, rerender, show } from '../lib.js';
import { assign, button, chips, field, heading, nameSearch, peopleDialog, playerLink, table } from './player-ui.js';

import { roleBulk } from './role-bulk.js';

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
    let changed = false;
    let busy = false;
    let ticket = 0;
    let members = [];
    const status = h('div', { role: 'status' });
    const select = h('select', { class: 'input', 'aria-label': 'Pick role to add', onchange: loadRole },
      h('option', { value: '', text: '-- Select a role --' }));
    const bulkHost = h('fieldset', { class: 'people-controls' });
    const single = h('fieldset', { class: 'people-controls' });
    const setBusy = (value) => { busy = value; select.disabled = value; single.disabled = value; };
    async function reloadMembers(roleId) {
      const data = await api('roles.members', { fleetId, roleId });
      if (!alive() || select.value !== roleId) return;
      members = list(data?.users);
    }
    single.append(nameSearch('player.search', alive, async (player) => {
      if (busy || !select.value) return;
      const roleId = select.value;
      setBusy(true); bulkHost.disabled = true;
      try {
        await assign(fleetId, player, roleId);
        if (!alive()) return;
        changed = true;
        await reloadMembers(roleId);
        if (!alive()) return;
        status.replaceChildren(h('p', { text: 'Added' }));
      } catch (err) {
        if (!alive()) return;
        status.replaceChildren(failure(err));
      }
      setBusy(false); bulkHost.disabled = false;
    }));
    async function loadRole() {
      const current = ++ticket;
      const roleId = select.value;
      members = []; bulkHost.replaceChildren(); single.disabled = !roleId;
      status.replaceChildren();
      if (!roleId) return;
      setBusy(true);
      try {
        await reloadMembers(roleId);
        if (!alive() || current !== ticket) return;
      } catch (err) {
        if (!alive() || current !== ticket) return;
        status.replaceChildren(failure(err));
      }
      setBusy(false);
      bulkHost.replaceChildren(roleBulk({ fleetId, roleId, fresh: alive, members: () => members,
        onBusy: setBusy, onDone: async () => {
          changed = true;
          await reloadMembers(roleId);
          if (!alive()) return;
        } }));
    }
    async function load() {
      select.disabled = true; single.disabled = true;
      try {
        const data = await api('roles.list', { fleetId });
        if (!alive()) return;
        select.append(...list(data?.roles).map((r) => h('option', { value: r.role_id, text: r.role_name })));
        select.disabled = false;
        if (selectedRole) select.value = selectedRole;
        await loadRole();
        if (!alive()) return;
      } catch (err) {
        if (alive()) status.replaceChildren(failure(err));
      }
    }
    load();
    return h('div', { class: 'form' }, field('Pick role to add:', select), single, bulkHost, status,
      h('footer', {}, button('Close', () => { close(); if (changed && fresh()) rerender(); }, 'filled-surface')));
  });
}
