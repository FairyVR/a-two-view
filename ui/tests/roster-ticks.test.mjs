// Roster's player role ticks: removing asks first, an admin role needs the typed word, and a
// cancelled change is undone on screen with nothing sent.
import { calls } from './stub.mjs';
import { $, button, confirm, sent, settle } from './dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ok = (data) => ({ ok: true, status: 200, data });
calls.answer = async (name, args) => {
  if (name === 'credentials_list') return [{ id: 'k1', label: 'one' }];
  const { endpointId } = args;
  if (endpointId === 'fleet.list') return ok({ items: [{ fleet_id: 'A' }], page: { pages: 1 } });
  if (endpointId === 'roles.list') return ok({ roles: [{ role_id: 'r1', role_name: 'Mods', permissions: [] }, { role_id: 'r2', role_name: 'Admins', permissions: ['admin'] }] });
  if (endpointId === 'player.listByFleet') return ok({ items: [{ user_id: 'u1', username: 'bob' }] });
  if (endpointId === 'player.roles') return ok({ roles: [{ role_id: 'r1' }] });
  if (endpointId === 'roles.assign') return ok({ success: true });
  return ok({});
};
location.pathname = '/roster/index.html';
localStorage.setItem('roster.fleet', 'A');
await import('../roster/main.js');
for (let i = 0; i < 3; i++) await settle();
await button($('case'), 'Roles…').click();
await settle();
const tick = (roleName) => $('case').find((node) => node.tagName === 'LABEL' && node.textContent.startsWith(roleName)).children[0];
const dialog = () => document.body.findAll((node) => node.tagName === 'DIALOG').at(-1);

test('unticking asks first; Cancel puts the tick back and sends nothing', async () => {
  const box = tick('Mods');
  box.checked = false;
  const change = box.dispatch('change');
  await settle();
  await button(dialog(), 'Cancel').click();
  await change;
  assert.equal(box.checked, true);
  assert.deepEqual(sent().filter(([id]) => id === 'roles.unassign'), []);
});

test('confirming the untick removes the role with the key the screen was drawn for', async () => {
  const box = tick('Mods');
  box.checked = false;
  const change = box.dispatch('change');
  await confirm('Remove');
  await change;
  assert.deepEqual(sent().filter(([id]) => id === 'roles.unassign'), [['roles.unassign', { fleetId: 'A', roleId: 'r1', userId: 'u1' }, 'k1']]);
});

test('ticking an admin role needs the typed word', async () => {
  const box = tick('Admins');
  box.checked = true;
  const change = box.dispatch('change');
  await settle();
  const add = button(dialog(), 'Add');
  assert.equal(add.disabled, true);
  const word = dialog().find((node) => node.tagName === 'INPUT');
  word.value = 'confirm';
  await word.dispatch('input');
  await confirm('Add');
  await change;
  assert.deepEqual(sent().filter(([id]) => id === 'roles.assign'), [['roles.assign', { fleetId: 'A' }, 'k1']]);
});
