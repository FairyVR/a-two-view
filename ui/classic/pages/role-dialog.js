import { api, failure, h, list, loadingBar, rerender } from '../lib.js';
import { assign, button, cell, confirmChange, field, nameSearch, peopleDialog, table } from './player-ui.js';

// These are fleet scopes shown in the saved dashboard and documented in API Discovery.
const PERMISSIONS = `admin fleet:join fleet:read fleet:write fleet_config:read fleet_config:write
fleet_report:read fleet_report:write station:read station:write station:create station:delete
station_config:read station_config:write custom_config:write config_netvars:write user_data:read
user_kick user_permissions:read user_roles:read user_roles:write user_ban:write user_ban:revoke
user_ban:update user_ban_short:write user:create user:delete role:read role:write record_entry:write
server_event:read server_event:write station:key:create`.split(/\s+/);

export function roleDialog({ fleetId, fresh }, role = {}) {
  peopleDialog(role.role_id ? `Modify ${role.role_name} Role` : 'Create New Role', fresh, (close, alive) => {
    let roleId = role.role_id;
    let busy = false;
    let unknownCreatedId = false;
    const permissions = new Set(list(role.permissions));
    const name = h('input', { class: 'input', value: role.role_name ?? 'New Role', required: true });
    const description = h('input', { class: 'input', value: role.role_description ?? '' });
    const permission = h('input', { class: 'input', list: 'people-permissions', placeholder: 'Add permissions...' });
    const selected = h('div', { class: 'people-chips' });
    const warning = h('p', { class: 'status bad' });
    const status = h('div', { role: 'status' });
    const members = h('div');
    const controls = h('fieldset', { class: 'form people-controls' });
    const adminBefore = list(role.permissions).includes('admin');
    function drawPermissions() {
      selected.replaceChildren(...[...permissions].map((p) => button(`${p} ×`, () => {
        permissions.delete(p); drawPermissions();
      }, 'filled-surface')));
      warning.textContent = permissions.has('admin')
        ? "This role contains the 'admin' permission. This implies FULL control of the fleet, up to and including deleting it." : '';
    }
    async function loadMembers() {
      members.replaceChildren(loadingBar('Loading role members'));
      try {
        const data = await api('roles.members', { fleetId, roleId });
        if (!alive()) return;
        members.replaceChildren(table(['Players', ''], list(data?.users).map((player) => h('tr', {},
          cell(player.username), h('td', {}, button('Remove', () => confirmChange('Remove player from role',
            `Remove ${player.username} from ${name.value}?`, async () => {
              await api('roles.unassign', { fleetId, roleId, userId: player.user_id });
              if (!alive()) return;
              await loadMembers();
              if (!alive()) return;
            }, alive, adminBefore), 'filled-error'))))));
      } catch (err) {
        if (alive()) members.replaceChildren(failure(err));
      }
    }
    async function save() {
      if (busy || unknownCreatedId || !alive()) return;
      busy = true; controls.disabled = true;
      status.replaceChildren(loadingBar('Saving role'));
      try {
        const body = { role_name: name.value.trim(), role_description: description.value };
        if (!roleId) {
          const created = await api('roles.create', { fleetId }, body);
          if (!alive()) return;
          roleId = created?.role_id;
          if (!roleId) {
            unknownCreatedId = true;
            throw new Error('The role was created but no role_id was returned. Close and refresh the roles page.');
          }
        } else {
          await api('roles.update', { fleetId, roleId }, body);
          if (!alive()) return;
        }
        await api('roles.updatePermissions', { fleetId, roleId }, { permissions: [...permissions] });
        if (!alive()) return;
        close(); rerender();
      } catch (err) {
        if (!alive()) return;
        status.replaceChildren(failure(err), h('p', { text: 'Some changes may have saved. Retry to finish or close and refresh.' }));
        busy = false; controls.disabled = false;
      }
    }
    const submit = () => {
      if (!name.value.trim()) { status.replaceChildren(failure('Enter a role name.')); return; }
      if (adminBefore || permissions.has('admin')) {
        confirmChange('Confirm admin role changes', 'Admin grants full control. Removing it may prevent fleet management.',
          save, alive, true);
      } else save();
    };
    controls.append(field('Role Name', name), field('Role Description', description),
      field('Permissions', permission), h('datalist', { id: 'people-permissions' },
        ...PERMISSIONS.map((p) => h('option', { value: p }))),
      button('+', () => {
        if (permission.value.trim()) permissions.add(permission.value.trim());
        permission.value = ''; drawPermissions();
      }),
      selected, warning);
    if (roleId) {
      controls.append(h('p', { text: `Role ID: ${roleId}` }), nameSearch('user.search', alive, async (player) => {
        if (busy) return;
        busy = true; controls.disabled = true;
        try {
          await assign(fleetId, player, roleId);
          if (!alive()) return;
          await loadMembers();
          if (!alive()) return;
          status.replaceChildren();
        } catch (err) {
          if (!alive()) return;
          status.replaceChildren(failure(err));
        }
        busy = false; controls.disabled = false;
      }), members);
      loadMembers();
    } else controls.append(h('p', { text: 'Create the role, then re-open this modal to add players to the role.' }));
    controls.append(h('footer', {}, roleId && button('Delete Role', () => confirmChange('Delete Role',
      `Delete ${role.role_name}? This removes the role from all its players.`, async () => {
        await api('roles.delete', { fleetId, roleId });
        if (!alive()) return;
        close(); rerender();
      }, alive, adminBefore), 'filled-error'), button('Cancel', close, 'filled-surface'), button('Submit', submit)));
    drawPermissions();
    return h('div', { class: 'form' }, controls, status);
  });
}
