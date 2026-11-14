// classic/lib.js: the permission rule (hide only after 401 "Invalid Permissions"), API errors,
// fleet discovery and time parsing. Runs against stand-in globals from stub.mjs.
import { calls, reset } from './stub.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, canRead, fleetRefused, forgetAnswers, openableFleets, parseTime } from '../classic/lib.js';
import { parseEventData } from '../classic/pages/server-events.js';
import { recurrence } from '../classic/pages/event-form.js';

const refused = { ok: false, status: 401, data: { error_name: 'Invalid Permissions' } };
const ok = (data = {}) => ({ ok: true, status: 200, data });
beforeEach(() => { reset(); forgetAnswers(); });

test('canRead is false only for 401 "Invalid Permissions"', async () => {
  const answers = {
    a: refused,
    b: { ok: false, status: 401, data: { error_name: 'Invalid Token' } },
    c: { ok: false, status: 403, data: { error_name: 'Invalid Permissions' } },
    d: { ok: false, status: 500, data: 'boom' },
    e: ok(),
  };
  calls.answer = async (_, { endpointId }) => answers[endpointId];
  assert.deepEqual(await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => canRead(id, {}))), [false, true, true, true, true]);
});

test('canRead treats a failed request (no key, network down) as allowed', async () => {
  calls.answer = async () => { throw 'network down'; };
  assert.equal(await canRead('fleet.get', { fleetId: 'f' }), true);
});

test('canRead asks once per key, endpoint and params until forgetAnswers', async () => {
  calls.answer = async () => ok();
  await canRead('roles.list', { fleetId: 'f' });
  await canRead('roles.list', { fleetId: 'f' });
  assert.equal(calls.log.length, 1);
  await canRead('roles.list', { fleetId: 'g' });
  assert.equal(calls.log.length, 2);
  forgetAnswers();
  await canRead('roles.list', { fleetId: 'f' });
  assert.equal(calls.log.length, 3);
});

test('fleetRefused hides nothing when every read is allowed', async () => {
  calls.answer = async () => ok();
  assert.deepEqual([...await fleetRefused('f')], []);
});

test('fleetRefused hides a refused tab, and Admin Settings once any read is refused', async () => {
  calls.answer = async (_, { endpointId }) => (endpointId === 'roles.list' ? refused : ok());
  assert.deepEqual([...await fleetRefused('f')].sort(), ['admin-settings', 'roles']);
});

test('fleetRefused keeps Moderation when either of its reads is allowed', async () => {
  calls.answer = async (_, { endpointId }) => (endpointId === 'reports.list' ? refused : ok());
  const hidden = await fleetRefused('f');
  assert.ok(!hidden.has('moderation'));
  assert.ok(hidden.has('admin-settings'));
});

test('fleetRefused does not hide on server errors', async () => {
  calls.answer = async () => ({ ok: false, status: 500, data: null });
  assert.deepEqual([...await fleetRefused('f')], []);
});

test('api returns data, and turns an HTTP error into a readable rejection', async () => {
  calls.answer = async () => ok({ x: 1 });
  assert.deepEqual(await api('fleet.get', { fleetId: 'f' }), { x: 1 });
  calls.answer = async () => ({ ok: false, status: 422, data: { detail: 'bad body' } });
  await assert.rejects(api('station.config.set', {}), /The API answered 422: bad body/);
  calls.answer = async () => ({ ok: false, status: 404, data: null });
  await assert.rejects(api('fleet.get', {}), /The API answered 404: null/);
});

test('api sends the selected credential, or null when none is picked', async () => {
  calls.answer = async () => ok();
  await api('fleet.get', { fleetId: 'f' });
  assert.equal(calls.log[0][1].credentialId, null);
});

test('openableFleets pages through fleet.list and keeps all but refused fleets', async () => {
  calls.answer = async (_, { endpointId, params }) => {
    if (endpointId === 'fleet.list') {
      return ok({ items: [{ fleet_id: `p${params.page}a` }, { fleet_id: `p${params.page}b` }], page: { pages: 2 } });
    }
    return params.fleetId === 'p1b' ? refused : params.fleetId === 'p2a' ? { ok: false, status: 500, data: null } : ok();
  };
  const fleets = await openableFleets();
  assert.deepEqual(fleets.map((f) => f.fleet_id), ['p1a', 'p2a', 'p2b']);
  assert.equal(calls.log.filter(([, a]) => a.endpointId === 'fleet.list').length, 2);
});

test('parseTime reads zone-less API times as UTC', () => {
  assert.equal(parseTime('2026-01-01T00:00:00'), Date.UTC(2026, 0, 1));
  assert.equal(parseTime('2026-01-01T00:00:00Z'), Date.UTC(2026, 0, 1));
  assert.equal(parseTime('2026-01-01T02:00:00+02:00'), Date.UTC(2026, 0, 1));
  assert.ok(Number.isNaN(parseTime(undefined)));
  assert.ok(Number.isNaN(parseTime('not a time')));
});

test('parseEventData parses JSON text, passes objects through, and gives undefined for junk', () => {
  assert.deepEqual(parseEventData('{"players":[]}'), { players: [] });
  const object = { a: 1 };
  assert.equal(parseEventData(object), object);
  assert.equal(parseEventData('{oops'), undefined);
});

test('recurrence describes the cron schedules the event form writes', () => {
  assert.equal(recurrence({ recurring: false }), 'No');
  assert.equal(recurrence({ recurring: true, schedule: '5 9 * * *' }), 'Daily at 09:05 UTC');
  assert.equal(recurrence({ recurring: true, schedule: '0 18 15 * *' }), 'Monthly on day 15 at 18:00 UTC');
  assert.equal(recurrence({ recurring: true, schedule: '30 20 * * 1,5' }), 'Every Monday, Friday at 20:30 UTC');
  assert.equal(recurrence({ recurring: true, schedule: '*/5 * * * *' }), 'Cron: */5 * * * * (UTC)');
  assert.equal(recurrence({ recurring: true, schedule: '' }), 'Yes');
});
