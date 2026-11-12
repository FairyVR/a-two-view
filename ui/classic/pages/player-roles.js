import { ago, api, failure, h, list, loadingBar, parseTime, rerender } from '../lib.js';
import { banDialog } from './ban-dialog.js';
import { assign, button, cell, chips, confirmChange, peopleDialog, table } from './player-ui.js';

export function chooseRoles(context, player, modify = false) {
  const { fleetId, base, fresh } = context;
  peopleDialog(modify ? `Modify User ${player.username}` : 'Choose Roles for Player', fresh, (close, alive) => {
    const content = h('div', {}, loadingBar('Loading roles'));
    const status = h('div', { role: 'status' });
    async function load() {
      try {
        const [available, assigned, bans] = await Promise.all([
          api('roles.list', { fleetId }), api('player.roles', { fleetId, userId: player.user_id }),
          modify ? api('player.bans', { fleetId, userId: player.user_id }) : Promise.resolve(null),
        ]);
        if (!alive()) return;
        const roles = list(available?.roles);
        const original = new Set(list(assigned?.roles)
          .filter((r) => !r.fleet_id || r.fleet_id === fleetId).map((r) => r.role_id));
        const selected = new Set(original);
        const changes = h('div', { class: 'people-chips' });
        const controls = h('fieldset', { class: 'form people-controls' });
        let busy = false;
        function drawChanges() {
          changes.replaceChildren(...roles.filter((r) => original.has(r.role_id) !== selected.has(r.role_id)).map((r) =>
            h('span', { class: selected.has(r.role_id) ? 'chip ok' : 'chip bad',
              text: `${selected.has(r.role_id) ? 'Add' : 'Remove'} ${r.role_name}` })));
        }
        async function apply() {
          if (busy || !alive()) return;
          busy = true; controls.disabled = true;
          try {
            for (const role of roles) {
              const id = role.role_id;
              if (original.has(id) === selected.has(id)) continue;
              if (selected.has(id)) {
                await assign(fleetId, player, id);
                if (!alive()) return;
                original.add(id);
              } else {
                await api('roles.unassign', { fleetId, userId: player.user_id, roleId: id });
                if (!alive()) return;
                original.delete(id);
              }
            }
            close(); rerender();
          } catch (err) {
            if (!alive()) return;
            status.replaceChildren(failure(err),
              h('p', { text: 'Successful changes were kept. Retry applies only the remaining changes.' }));
            drawChanges(); busy = false; controls.disabled = false;
          }
        }
        function submit() {
          const removed = roles.filter((r) => original.has(r.role_id) && !selected.has(r.role_id));
          const adminChanged = roles.some((r) => list(r.permissions).includes('admin')
            && original.has(r.role_id) !== selected.has(r.role_id));
          if (removed.length || adminChanged) confirmChange('Confirm role changes',
            'Apply these role changes? Removing admin access may prevent fleet management.', apply, alive, adminChanged);
          else apply();
        }
        controls.append(h('p', { text: player.username ?? player.user_id }),
          h('a', { class: 'anchor', href: `${base}/roles`, text: 'Create more roles', onclick: close }),
          table(['Role Name', 'Permissions'], roles.map((role) => {
            const input = h('input', { type: 'checkbox', onchange: () => {
              if (input.checked) selected.add(role.role_id); else selected.delete(role.role_id);
              drawChanges();
            } });
            input.checked = selected.has(role.role_id);
            return h('tr', {}, h('td', {}, h('label', { class: 'people-choice' }, input,
              h('span', {}, h('strong', { text: role.role_name }), h('small', { text: role.role_description ?? '' })))),
            h('td', {}, chips(role.permissions)));
          })), h('p', { text: roles.length ? '' : 'No roles found.' }),
          h('h3', { text: 'Changes:' }), changes,
          h('footer', {}, button('Cancel', close, 'filled-surface'), button(modify ? 'Submit' : 'Apply Changes', submit)));
        if (modify) {
          const banned = list(bans?.items).some((b) => !b.revoked && (!b.expiration || parseTime(b.expiration) > Date.now()));
          const info = h('table', { class: 'table' }, h('tbody', {},
            ...[['Username', player.username], ['User ID', player.user_id], ['Discord ID', player.discord_id ?? 'Not Linked'],
              ['Date Created', ago(player.created)], ['Last Login', ago(player.last_login)],
              ['Banned', banned ? 'Yes' : 'No']].map(([label, value]) =>
              h('tr', {}, h('th', { scope: 'row', text: label }), cell(value)))));
          controls.prepend(info, h('div', { class: 'toolbar' },
            !banned && button('Ban', () => banDialog({ fleetId, username: player.username, onDone: () => { if (fresh()) rerender(); } })),
            banned && button('Unban', () => confirmChange('Unban Player', `Revoke bans for ${player.username}?`, async () => {
              await api('moderation.unban', { fleetId, userId: player.user_id });
              if (!alive()) return;
              close(); rerender();
            }, alive), 'filled-surface'),
            h('a', { class: 'anchor', href: `${base}/players/${encodeURIComponent(player.user_id)}`,
              text: 'Show Ban History', onclick: close })));
        }
        content.replaceChildren(controls);
      } catch (err) {
        if (alive()) content.replaceChildren(failure(err));
      }
    }
    load();
    return h('div', { class: 'form' }, content, status, button('Close', close, 'filled-surface'));
  });
}
