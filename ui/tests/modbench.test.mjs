// Mod Bench run in a fake DOM: a case writes only to the fleet and key it was drawn for, and a
// case left over from before a fleet switch sends nothing.
import { calls } from './stub.mjs';
import { $, button, confirm, sent, settle } from './dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ok = (data) => ({ ok: true, status: 200, data });
const failing = new Set();
calls.answer = async (name, args) => {
  if (name === 'credentials_list') return [{ id: 'k1', label: 'one' }];
  const { endpointId, params } = args;
  if (failing.has(endpointId)) return { ok: false, status: 500, data: { detail: 'boom' } };
  if (endpointId === 'fleet.list') return ok({ items: [{ fleet_id: 'A' }, { fleet_id: 'B' }], page: { pages: 1 } });
  if (endpointId === 'reports.list') return ok({ items: params.fleetId === 'A' ? [{ report_id: 'r1', reported_username: 'bob', reported_player_id: 'u1', reason: 'griefing' }] : [] });
  if (endpointId === 'moderation.bans') return ok({ bans: [] });
  return ok({ items: [] });
};
localStorage.setItem('modbench.fleet', 'A');
failing.add('player.bans');
await import('../modbench/main.js');
await settle();

test('a failed ban-history read says the ban status is unknown, not "Not banned"', () => {
  const record = $('case').textContent;
  assert.match(record, /Ban status unknown/);
  assert.doesNotMatch(record, /Not banned/);
  failing.clear();
});

test("a case's ban goes to the fleet and key it was drawn for", async () => {
  const click = button($('case'), 'Ban').click(); // resolves once the dialog is answered
  await confirm('Ban');
  await click;
  const ban = sent().filter(([id]) => id === 'moderation.banByUsername');
  assert.deepEqual(ban, [['moderation.banByUsername', { fleetId: 'A' }, 'k1']]);
});

test('switching fleet clears the case at once, and its old Ban button sends nothing', async () => {
  await settle();
  const oldBan = button($('case'), 'Ban');
  assert.ok(oldBan, 'the report case is on screen');
  calls.log.length = 0;
  $('fleet').value = 'B';
  const switching = $('fleet').dispatch('change');
  assert.doesNotMatch($('case').textContent, /bob/, 'the old case is gone before the new queue loads');
  await switching;
  const click = oldBan.click();
  await confirm('Ban');
  await click;
  assert.deepEqual(sent().filter(([id]) => id === 'moderation.banByUsername'), []);
  assert.match($('toasts').textContent, /out of date/);
});
