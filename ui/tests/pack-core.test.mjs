// The shared core.js the task packs each carry a copy of.
import { calls, reset } from './stub.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { api, credentialId, list, loadKeys, message, openableFleets, prefs, stationState, useKey } from '../modbench/core.js';

const ok = (data = {}) => ({ ok: true, status: 200, data });
beforeEach(reset);

test('every pack carries the same core.js', () => {
  const read = (pack) => readFileSync(new URL(`../${pack}/core.js`, import.meta.url), 'utf8');
  for (const pack of ['pocket', 'roster', 'stationcontrol', 'wallboard']) assert.equal(read(pack), read('modbench'), `${pack}/core.js drifted`);
});

test('api marks only 401 "Invalid Permissions" as refused', async () => {
  const fail = async (res) => { calls.answer = async () => res; return api('x', {}).catch((err) => err); };
  const a = await fail({ ok: false, status: 401, data: { error_name: 'Invalid Permissions' } });
  assert.equal(a.status, 401);
  assert.equal(a.refused, true);
  const b = await fail({ ok: false, status: 401, data: { error_name: 'Invalid Token' } });
  assert.equal(b.refused, false);
  const c = await fail({ ok: false, status: 500, data: undefined });
  assert.equal(c.refused, false);
  assert.match(c.message, /The API answered 500/);
});

test('api passes the chosen credential', async () => {
  calls.answer = async () => [{ id: 'k1', label: 'one' }, { id: 'k2', label: 'two' }];
  useKey('k2');
  await loadKeys();
  assert.equal(credentialId, 'k2');
  calls.answer = async () => ok({ done: true });
  assert.deepEqual(await api('fleet.get', { fleetId: 'f' }), { done: true });
  assert.equal(calls.log.at(-1)[1].credentialId, 'k2');
});

test('loadKeys falls back to the first key when the remembered one is gone', async () => {
  prefs.set('credential', 'gone');
  calls.answer = async () => [{ id: 'k1', label: 'one' }];
  await loadKeys();
  assert.equal(credentialId, 'k1');
  calls.answer = async () => [];
  await loadKeys();
  assert.equal(credentialId, null);
});

test('prefs are namespaced by pack and survive storage failures', () => {
  prefs.set('fleet', 'f1');
  assert.equal(localStorage.getItem('modbench.fleet'), 'f1');
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  try {
    assert.equal(prefs.get('fleet'), null);
    assert.doesNotThrow(() => prefs.set('fleet', 'f2'));
  } finally { globalThis.localStorage = saved; }
});

test('openableFleets keeps a fleet unless fleet.get was refused', async () => {
  calls.answer = async (name, { endpointId, params }) => {
    if (endpointId === 'fleet.list') return ok({ items: [{ fleet_id: 'a' }, { fleet_id: 'b' }, { fleet_id: 'c' }], page: { pages: 1 } });
    if (params.fleetId === 'b') return { ok: false, status: 401, data: { error_name: 'Invalid Permissions' } };
    if (params.fleetId === 'c') return { ok: false, status: 503, data: null };
    return ok();
  };
  assert.deepEqual((await openableFleets()).map((f) => f.fleet_id), ['a', 'c']);
});

test('stationState words a station as the official dashboard does', () => {
  assert.deepEqual(stationState({ online: false }), ['offline', 'Offline']);
  assert.deepEqual(stationState({ online: true, disabled: true }), ['hidden', 'Online, not visible in-game']);
  assert.deepEqual(stationState({ online: true }), ['online', 'Online']);
});

test('list and message are safe on junk', () => {
  assert.deepEqual(list(null), []);
  assert.deepEqual(list({ length: 1 }), []);
  assert.equal(message(new Error('x')), 'x');
  assert.equal(message('plain'), 'plain');
  assert.equal(message(undefined), 'undefined');
});
