// Mod Bench's templates, duration suggestion and bulk actions, run in the fake DOM: each write
// goes to the right fleet and key with the body classic sends.
import { calls } from './stub.mjs';
import { $, button, confirm, settle } from './dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ok = (data) => ({ ok: true, status: 200, data });
let bravoDown = true; // Bravo refuses the first ban, to check a retry goes only there
const future = new Date(Date.now() + 86400000).toISOString();
calls.answer = async (name, args) => {
  if (name === 'credentials_list') return [{ id: 'k1', label: 'one' }];
  const { endpointId, params } = args;
  if (endpointId === 'fleet.list') return ok({ items: [{ fleet_id: 'A', fleet_name: 'Alpha' }, { fleet_id: 'B', fleet_name: 'Bravo' }], page: { pages: 1 } });
  if (endpointId === 'reports.list') {
    return ok({ items: params.fleetId !== 'A' ? [] : [
      { report_id: 'r1', reported_username: 'bob', reported_player_id: 'u1', reason: 'griefing', created: '2026-11-13T00:00:00Z' },
      { report_id: 'r2', reported_username: 'bob', reported_player_id: 'u1', reason: 'spam', created: '2026-11-12T00:00:00Z' },
      { report_id: 'r3', reported_username: 'eve', reported_player_id: 'u2', reason: 'afk', created: '2026-11-11T00:00:00Z' },
    ] });
  }
  if (endpointId === 'moderation.bans') {
    return ok({ bans: [
      { ban_id: 'perm', user_id: 'u3', username: 'pat', timestamp: '2026-11-01T00:00:00Z', expiration: null, reason: '' },
      { ban_id: 'timed', user_id: 'u4', username: 'tim', timestamp: '2026-11-13T00:00:00Z', expiration: future, reason: 'x' },
      { ban_id: 'gone', user_id: 'u5', username: 'old', timestamp: '2026-11-01T00:00:00Z', expiration: null, revoked: true },
    ] });
  }
  if (endpointId === 'moderation.getBan') {
    return ok(params.banId === 'timed' ? { reason: 'x', duration: 1440, comments: 'note' } : { reason: '', duration: -1 });
  }
  if (endpointId === 'player.bans') return ok({ items: [{ ban_id: 'old1' }] });
  if (endpointId === 'moderation.banByUsername' && params.fleetId === 'B' && bravoDown) {
    bravoDown = false;
    return { ok: false, status: 500, data: { detail: 'busy' } };
  }
  return ok({ items: [] });
};
localStorage.setItem('modbench.fleet', 'A');
localStorage.setItem('a2view.banTemplates.A', JSON.stringify([{ name: 'Spam', reason: 'Spamming chat', duration: 43200 }]));
await import('../modbench/main.js');
await settle();

const writes = () => calls.log.filter(([name, a]) => name === 'endpoint_call' && !/\.(list|bans|get|getBan|search|againstUser)$/.test(a.endpointId) && a.endpointId !== 'player.bans')
  .map(([, a]) => [a.endpointId, a.params, a.credentialId, a.body]);
const byLabel = (label) => $('case').find((node) => node.attrs?.['aria-label'] === label);
const checkboxIn = (text) => $('case').find((node) => node.tagName === 'LABEL' && node.textContent.includes(text)).children[0];

test("the ban form suggests a length from the player's earlier bans", () => {
  assert.match($('case').textContent, /Suggested: 7 days \(1 earlier ban in this fleet\)/);
  const chip = $('case').find((node) => node.dataset?.value === '10080');
  assert.equal(chip.getAttribute('aria-pressed'), 'true');
});

test('a saved template fills the reason and duration', async () => {
  const pick = byLabel('Reason template');
  assert.match(pick.textContent, /Spam \(30 days\)/);
  pick.value = '0';
  await pick.dispatch('change');
  assert.equal(byLabel('Reason for the ban').value, 'Spamming chat');
  assert.equal($('case').find((node) => node.dataset?.value === '43200').getAttribute('aria-pressed'), 'true');
});

test('review: extend reads each ban, sends classic\'s full edit body, and skips permanent bans', async () => {
  calls.log.length = 0;
  await $('view-review').click();
  const all = byLabel('Select every ban shown');
  all.checked = true;
  await all.dispatch('change');
  assert.match($('case').textContent, /2 of 2 selected/, 'the revoked ban is not listed');
  const click = button($('case'), 'Extend').click();
  await confirm('Extend by 24 h');
  await click;
  assert.deepEqual(writes(), [['moderation.updateBan', { banId: 'timed', fleetId: 'A' }, 'k1', { reason: 'x', duration: 2880, comments: 'note' }]]);
  assert.match($('case').textContent, /Skipped/);
  assert.match($('case').textContent, /1 done, 1 skipped/);
});

test('review: lift unbans each ticked player in this fleet', async () => {
  calls.log.length = 0;
  const permanent = checkboxIn('Permanent only');
  permanent.checked = true;
  await permanent.dispatch('change');
  const click = button($('case'), 'Lift').click();
  await confirm('Lift');
  await click;
  assert.deepEqual(writes(), [['moderation.unban', { userId: 'u3', fleetId: 'A' }, 'k1', undefined]]);
});

test('repeat offenders: ban once, then dismiss each loaded report of that player', async () => {
  calls.log.length = 0;
  await $('view-triage').click();
  assert.match($('case').textContent, /reads at most 1000/);
  await button($('case'), 'Ban and dismiss all…').click(); // bob, with 2 reports, is first
  const click = button($('case'), 'Ban and dismiss all').click();
  await confirm('Ban');
  await click;
  await settle();
  assert.deepEqual(writes().map(([id, params]) => [id, params]), [
    ['moderation.banByUsername', { fleetId: 'A' }],
    ['reports.delete', { reportId: 'r1', fleetId: 'A' }],
    ['reports.delete', { reportId: 'r2', fleetId: 'A' }],
  ]);
  assert.equal($('count-reports').textContent, '1');
  calls.log.length = 0; // a second click does not ban again
  await button($('case'), 'Ban and dismiss all').click();
  assert.deepEqual(writes(), []);
});

test('ban in several fleets: one request per fleet, each pinned to its fleet and the same key', async () => {
  calls.log.length = 0;
  await $('ban-new').click();
  byLabel('Username to ban').value = 'zed';
  byLabel('Reason for the ban').value = 'cheating';
  const also = checkboxIn('Also ban in other fleets');
  also.checked = true;
  await also.dispatch('change');
  await settle();
  const bravo = checkboxIn('Bravo');
  bravo.checked = true;
  const click = button($('case'), 'Ban').click();
  await confirm('Ban');
  await click;
  const body = { username: 'zed', reason: 'cheating', duration: 1440 };
  assert.deepEqual(writes(), [
    ['moderation.banByUsername', { fleetId: 'A' }, 'k1', body],
    ['moderation.banByUsername', { fleetId: 'B' }, 'k1', body],
  ]);
  assert.match($('case').textContent, /Failed.*Bravo.*busy/);

  calls.log.length = 0; // a retry goes only to the fleet that failed, not here again
  const retry = button($('case'), 'Ban').click();
  await confirm('Ban');
  await retry;
  assert.deepEqual(writes(), [['moderation.banByUsername', { fleetId: 'B' }, 'k1', body]]);

  calls.log.length = 0; // and with nothing left ticked, nothing is sent
  await button($('case'), 'Ban').click();
  assert.deepEqual(writes(), []);
  assert.match($('toasts').textContent, /already banned in this fleet/);
});
