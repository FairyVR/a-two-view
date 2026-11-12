import { api, failure, h, list, loadingBar, show } from '../lib.js';
import { assign, button, confirmChange, field, heading, nameSearch, playerLink, table } from './player-ui.js';
import { PERMISSIONS, permissionGroup } from './role-permissions.js';
import { roleBulk } from './role-bulk.js';

export default async function rolePage({ fleetId, base, rest, fresh }) {
  const roleId = rest[0];
  show(heading('Role'), loadingBar('Loading role'));
  try {
    const data = await api('roles.list', { fleetId });
    if (!fresh()) return;
    const role = list(data?.roles).find((r) => r.role_id === roleId);
    if (!role) { show(heading('Role not found')); return; }
    let permissions = new Set(list(role.permissions));
    const scopes = [...new Set([...PERMISSIONS, ...permissions])];
    let permissionBusy = false;
    let memberBusy = false;
    let players = [];
    let memberTicket = 0;
    const title = heading(role.role_name);
    const name = h('input', { class: 'input', value: role.role_name, oninput: dirty });
    const description = h('input', { class: 'input', value: role.role_description ?? '', oninput: dirty });
    const details = h('fieldset', { class: 'form people-controls' });
    const status = h('div', { role: 'status' });
    const save = button('Save', async () => {
      const body = { role_name: name.value.trim(), role_description: description.value };
      details.disabled = true;
      try {
        await api('roles.update', { fleetId, roleId }, body);
        if (!fresh()) return;
        Object.assign(role, body); title.textContent = role.role_name;
        status.replaceChildren(h('p', { text: 'Saved' }));
      } catch (err) {
        if (!fresh()) return;
        status.replaceChildren(failure(err));
      }
      details.disabled = false; dirty();
    });
    function dirty() {
      save.disabled = !name.value.trim() ||
        (name.value.trim() === role.role_name && description.value === (role.role_description ?? ''));
    }
    details.append(field('Name', name), field('Description', description), save); dirty();
    const permissionStatus = h('div', { role: 'status' });
    const permissionControls = h('fieldset', { class: 'people-controls form' });
    const groups = h('div', { class: 'role-permission-groups' });
    const custom = h('input', { class: 'input', placeholder: 'scope:name' });
    let savedTimer;
    function drawPermissions() {
      const grouped = new Map();
      for (const scope of scopes) {
        const group = PERMISSIONS.includes(scope) ? permissionGroup(scope) : 'Other';
        if (!grouped.has(group)) grouped.set(group, []);
        const input = h('input', { type: 'checkbox', role: 'switch' });
        input.checked = permissions.has(scope);
        input.addEventListener('change', () => {
          const enabled = input.checked;
          input.checked = permissions.has(scope);
          changePermission(scope, enabled);
        });
        grouped.get(group).push(h('label', { class: 'toggle role-permission' }, input, h('span', { text: scope })));
      }
      groups.replaceChildren(...[...grouped].map(([group, toggles]) =>
        h('section', {}, h('h3', { class: 'h3', text: group }), ...toggles)));
    }
    function changePermission(scope, enabled) {
      if (permissionBusy || !fresh()) return;
      const write = async () => {
        if (permissionBusy || !fresh()) return;
        permissionBusy = true; permissionControls.disabled = true;
        clearTimeout(savedTimer); permissionStatus.replaceChildren(loadingBar('Saving permission'));
        const next = new Set(permissions);
        if (enabled) next.add(scope); else next.delete(scope);
        try {
          await api('roles.updatePermissions', { fleetId, roleId }, { permissions: [...next] });
          if (!fresh()) return;
          permissions = next;
          if (!scopes.includes(scope)) scopes.push(scope);
          custom.value = '';
          permissionStatus.replaceChildren(h('p', { text: 'Saved' }));
          savedTimer = setTimeout(() => { if (fresh()) permissionStatus.replaceChildren(); }, 2000);
        } catch (err) {
          if (!fresh()) return;
          permissionStatus.replaceChildren(failure(err));
        }
        permissionBusy = false; permissionControls.disabled = false; drawPermissions();
      };
      if (scope === 'admin') confirmChange('Change admin permission',
        'Admin grants full control of the fleet. Removing it may prevent fleet management.', write, fresh, true);
      else write();
    }
    permissionControls.append(groups, field('Add custom permission', custom), button('Add permission', () => {
      const scope = custom.value.trim();
      if (scope) changePermission(scope, true);
    }));
    drawPermissions();
    const members = h('div');
    const memberStatus = h('div', { role: 'status' });
    const single = h('fieldset', { class: 'people-controls' });
    const bulkHost = h('fieldset', { class: 'people-controls' });
    async function loadMembers() {
      const ticket = ++memberTicket;
      members.replaceChildren(loadingBar('Loading role members'));
      try {
        const data = await api('roles.members', { fleetId, roleId });
        if (!fresh() || ticket !== memberTicket) return;
        players = list(data?.users);
        members.replaceChildren(table(['Player', ''], players.map((player) => h('tr', {},
          h('td', {}, playerLink(base, player)), h('td', {}, button('Remove', () => {
            if (memberBusy) return;
            confirmChange('Remove player from role', `Remove ${player.username} from ${role.role_name}?`, async () => {
              if (memberBusy) return;
              memberBusy = true; single.disabled = true; bulkHost.disabled = true;
              try {
                await api('roles.unassign', { fleetId, roleId, userId: player.user_id });
                if (!fresh()) return;
                await loadMembers();
                if (!fresh()) return;
                buildBulk();
              } finally {
                if (fresh()) { memberBusy = false; single.disabled = false; bulkHost.disabled = false; }
              }
            }, fresh);
          }, 'filled-error'))))), !players.length ? h('p', { text: 'No members.' }) : h('span'));
      } catch (err) {
        if (fresh() && ticket === memberTicket) members.replaceChildren(failure(err));
      }
    }
    function buildBulk() {
      bulkHost.replaceChildren(roleBulk({ fleetId, roleId, fresh, members: () => players, onDone: loadMembers,
        onBusy: (busy) => { memberBusy = busy; single.disabled = busy; } }));
    }
    single.append(nameSearch('player.search', fresh, async (player) => {
      if (memberBusy) return;
      memberBusy = true; single.disabled = true; bulkHost.disabled = true;
      try {
        await assign(fleetId, player, roleId);
        if (!fresh()) return;
        await loadMembers();
        if (!fresh()) return;
        memberStatus.replaceChildren(h('p', { text: 'Added' }));
      } catch (err) {
        if (!fresh()) return;
        memberStatus.replaceChildren(failure(err));
      }
      memberBusy = false; single.disabled = false; bulkHost.disabled = false;
    }));
    buildBulk();
    show(h('a', { href: `${base}/roles`, text: '← Roles' }), title,
      h('div', { class: 'people-detail' }, details, status,
        h('section', {}, h('h2', { class: 'h3', text: 'Permissions' }),
          h('p', { text: 'Changes save immediately. Admin grants full control of the fleet.' }), permissionControls, permissionStatus),
        h('section', {}, h('h2', { class: 'h3', text: 'Members' }), members, single, memberStatus, bulkHost),
        h('section', {}, button('Delete role', () => {
          if (permissionBusy || memberBusy) return;
          confirmChange('Delete role', `Delete ${role.role_name}? This removes it from all players.`, async () => {
            if (permissionBusy || memberBusy) return;
            await api('roles.delete', { fleetId, roleId });
            if (!fresh()) return;
            location.hash = `${base}/roles`;
          }, fresh, permissions.has('admin'));
        }, 'filled-error'))));
    await loadMembers();
    if (!fresh()) return;
  } catch (err) {
    if (fresh()) show(heading('Role'), failure(err));
  }
}
