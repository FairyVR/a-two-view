// Roster run in a fake DOM: a failed members read keeps the "Add players" form.
import { calls } from './stub.mjs';
import { $, button, sent, settle } from './dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ok = (data) => ({ ok: true, status: 200, data });
calls.answer = async (name, args) => {
  if (name === 'credentials_list') return [{ id: 'k1', label: 'one' }];
  const { endpointId } = args;
  if (endpointId === 'fleet.list') return ok({ items: [{ fleet_id: 'A' }], page: { pages: 1 } });
  if (endpointId === 'roles.list') return ok({ roles: [{ role_id: 'r1', role_name: 'Mods', permissions: [] }] });
  if (endpointId === 'roles.members') return { ok: false, status: 500, data: { detail: 'boom' } };
  if (endpointId === 'roles.assign') return ok({ success: true });
  return ok({ items: [] });
};
location.pathname = '/roster/index.html';
localStorage.setItem('roster.fleet', 'A');
await import('../roster/main.js');
await settle();

test('a members read that fails with 500 shows the error and keeps the add form', async () => {
  await $('queue').find((node) => node.tagName === 'BUTTON' && /Mods/.test(node.textContent)).click();
  await settle();
  const names = $('case').find((node) => node.attrs['aria-label'] === 'Usernames to add');
  assert.ok(names, 'the add form is still there');
  assert.match($('case').textContent, /The API answered 500/);
  names.value = 'alice';
  await button($('case'), 'Add to role').click();
  assert.deepEqual(sent().filter(([id]) => id === 'roles.assign'), [['roles.assign', { fleetId: 'A' }, 'k1']]);
});
