// Mod Bench's pure helpers: duration suggestion, report grouping, the ban review list, moving
// a ban's end, bulk outcomes and the template storage.
import { groupReports, readTemplates, reviewBans, runEach, shiftedDuration, suggestDuration, tally, templateKey, writeTemplates } from '../modbench/logic.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const parse = (iso) => Date.parse(iso);

test('suggested length: first ban 24 h, second 7 days, then permanent; revoked bans do not count', () => {
  assert.deepEqual(suggestDuration([]), { earlier: 0, minutes: 1440 });
  assert.deepEqual(suggestDuration([{}]), { earlier: 1, minutes: 10080 });
  assert.deepEqual(suggestDuration([{}, {}]), { earlier: 2, minutes: -1 });
  assert.deepEqual(suggestDuration([{}, {}, {}]).minutes, -1);
  assert.deepEqual(suggestDuration([{ revoked: true }, {}]), { earlier: 1, minutes: 10080 });
});

test('reports group by accused player, most reports first', () => {
  const groups = groupReports([
    { report_id: 1, reported_player_id: 'u2', reported_username: 'eve' },
    { report_id: 2, reported_player_id: 'u1', reported_username: 'bob' },
    { report_id: 3, reported_player_id: 'u1' },
    { report_id: 4, reported_username: 'nameonly' },
  ]);
  assert.deepEqual(groups.map((g) => [g.username, g.reports.map((r) => r.report_id)]),
    [['bob', [2, 3]], ['eve', [1]], ['nameonly', [4]]]);
});

test('review list: active bans only, soonest end first, permanent last, with filters', () => {
  const now = parse('2026-11-14T00:00:00Z');
  const bans = [
    { ban_id: 'perm', expiration: null, reason: '' },
    { ban_id: 'late', expiration: '2026-12-01T00:00:00Z', reason: 'x' },
    { ban_id: 'soon', expiration: '2026-11-15T00:00:00Z', reason: ' ' },
    { ban_id: 'over', expiration: '2026-11-01T00:00:00Z', reason: 'x' },
    { ban_id: 'lifted', expiration: null, revoked: true },
  ];
  const ids = (opts) => reviewBans(bans, { now, parse, ...opts }).map((b) => b.ban_id);
  assert.deepEqual(ids({}), ['soon', 'late', 'perm']);
  assert.deepEqual(ids({ permanent: true }), ['perm']);
  assert.deepEqual(ids({ noReason: true }), ['soon', 'perm']);
});

test("moving a ban's end: adds minutes, skips permanent bans, never sends a duration below 1", () => {
  const ban = { timestamp: '2026-11-14T00:00:00Z', expiration: '2026-11-15T00:00:00Z', duration: 1440 };
  assert.deepEqual(shiftedDuration(ban, 60, parse), { duration: 1500 });
  assert.deepEqual(shiftedDuration({ ...ban, duration: undefined }, -60, parse), { duration: 1380 }, 'derived from the times');
  assert.ok(shiftedDuration({ ...ban, duration: -1, expiration: null }, 60, parse).skip);
  assert.ok(shiftedDuration(ban, -1440, parse).skip, 'zero would not be a valid duration');
  assert.ok(shiftedDuration(ban, -2000, parse).skip, 'negative means permanent');
});

test('bulk runs go one at a time and report ok, refused, error and skipped', async () => {
  const order = [];
  const refused = Object.assign(new Error('401'), { refused: true });
  const results = await runEach([1, 2, 3, 4], async (n) => {
    order.push(n);
    if (n === 2) throw refused;
    if (n === 3) throw new Error('boom');
    return n === 4 ? { skip: 'permanent' } : { success: true };
  });
  assert.deepEqual(order, [1, 2, 3, 4]);
  assert.deepEqual(results.map((r) => r.kind), ['ok', 'refused', 'error', 'skipped']);
  assert.equal(results[2].text, 'boom');
  const t = tally(results);
  assert.deepEqual([t.ok, t.refused, t.error, t.skipped], [1, 1, 1, 1]);
  assert.equal(t.text, '1 done, 1 refused, 1 failed, 1 skipped');
  assert.equal(tally([{ kind: 'ok' }, { kind: 'ok' }]).text, '2 done');
  assert.equal(tally([]).text, 'Nothing to do');
});

test('templates: per fleet, invalid entries dropped, empty list removes the key, storage errors tolerated', () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  const spam = { name: 'Spam', reason: 'Spamming chat', duration: 43200 };
  assert.equal(writeTemplates(storage, 'A', [spam]), true);
  assert.deepEqual(readTemplates(storage, 'A'), [spam]);
  assert.deepEqual(readTemplates(storage, 'B'), []);
  map.set(templateKey('B'), JSON.stringify([spam, { name: 'bad', reason: 'x', duration: 0 }, { name: '', reason: 'x', duration: 5 }, null]));
  assert.deepEqual(readTemplates(storage, 'B'), [spam]);
  writeTemplates(storage, 'A', []);
  assert.equal(map.has(templateKey('A')), false);
  map.set(templateKey('C'), '{not json');
  assert.deepEqual(readTemplates(storage, 'C'), []);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(readTemplates(broken, 'A'), []);
  assert.equal(writeTemplates(broken, 'A', [spam]), false);
  assert.deepEqual(readTemplates(null, 'A'), []);
});
