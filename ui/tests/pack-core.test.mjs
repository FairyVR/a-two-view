// The shared core.js the task packs each carry a copy of.
import { calls, reset } from './stub.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allFleets, api, credentialId, list, loadKeys, message, openableFleets, pool, prefs, restartValue, stationState, useKey, watchKeys } from '../modbench/core.js';

const ok = (data = {}) => ({ ok: true, status: 200, data });
beforeEach(reset);

test('every pack carries the same core.js', () => {
  const read = (pack) => readFileSync(new URL(`../${pack}/core.js`, import.meta.url), 'utf8');
  for (const pack of ['bulktools', 'fleetsetup', 'pocket', 'roster', 'stationcontrol', 'wallboard']) assert.equal(read(pack), read('modbench'), `${pack}/core.js drifted`);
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

test('api turns a plain-string rejection from invoke into an Error', async () => {
  calls.answer = async () => { throw 'no key stored'; };
  const err = await api('fleet.get', { fleetId: 'f' }).catch((e) => e);
  assert.ok(err instanceof Error);
  assert.equal(err.message, 'no key stored');
});

const pages = (count) => async (_, { endpointId, params }) => (endpointId === 'fleet.list'
  ? ok({ items: [{ fleet_id: `p${params.page}` }], page: { pages: count } }) : ok());

test('allFleets pages through to the last page, past 20', async () => {
  calls.answer = pages(25);
  assert.equal((await allFleets()).length, 25);
});

test('allFleets stops at its hard limit with a message when pages never end', async () => {
  calls.answer = pages(Infinity);
  assert.equal((await allFleets()).length, 1000);
});

test('openableFleets reuses a key\'s access answer within maxAgeMs, per key', async () => {
  calls.answer = async (name, args) => (name === 'credentials_list' ? [{ id: 'k1' }, { id: 'k2' }] : pages(1)(name, args));
  const fleetGets = () => calls.log.filter(([, a]) => a?.endpointId === 'fleet.get').length;
  useKey('k1');
  await loadKeys();
  await openableFleets(60_000);
  await openableFleets(60_000);
  assert.equal(fleetGets(), 1);
  await openableFleets(0); // no maxAge: ask again
  assert.equal(fleetGets(), 2);
  useKey('k2');
  await openableFleets(60_000);
  assert.equal(fleetGets(), 3);
});

test('openableFleets asks about a fleet it has not seen even while the cache is fresh', async () => {
  let count = 1;
  calls.answer = async (_, { endpointId, params }) => (endpointId === 'fleet.list'
    ? ok({ items: Array.from({ length: count }, (__, i) => ({ fleet_id: `n${i}` })), page: { pages: 1 } }) : ok());
  useKey('k3');
  await openableFleets(60_000);
  count = 2;
  assert.deepEqual((await openableFleets(60_000)).map((f) => f.fleet_id), ['n0', 'n1']);
  assert.deepEqual(calls.log.filter(([, a]) => a?.endpointId === 'fleet.get').map(([, a]) => a.params.fleetId), ['n0', 'n1']);
});

test('openableFleets files each answer under the key that asked, even across A→B→A switches', async () => {
  // k6 may open fleet s, k7 may not. The user flips k6 → k7 → k6 while k6's check is in flight.
  calls.answer = async (_, { endpointId, credentialId: key }) => {
    if (endpointId === 'fleet.list') { useKey('k7'); return ok({ items: [{ fleet_id: 's' }], page: { pages: 1 } }); }
    useKey('k6');
    return key === 'k6' ? ok() : { ok: false, status: 401, data: { error_name: 'Invalid Permissions' } };
  };
  useKey('k6');
  assert.deepEqual((await openableFleets(60_000)).map((f) => f.fleet_id), ['s']);
  const keys = calls.log.filter(([, a]) => a?.endpointId).map(([, a]) => a.credentialId);
  assert.deepEqual(keys, ['k6', 'k6'], 'every request stays on the key it started with');
  useKey('k6');
  assert.deepEqual((await openableFleets(60_000)).map((f) => f.fleet_id), ['s'], 'k6 cache still says open');
});

test('watchKeys calls back only when the stored keys changed', async () => {
  const handlers = [];
  const saved = window.addEventListener;
  window.addEventListener = (name, fn) => handlers.push(fn);
  try {
    calls.answer = async () => [{ id: 'k1' }];
    await loadKeys();
    let changed = 0;
    watchKeys(() => { changed += 1; });
    const fire = async () => { handlers.at(-1)(); await new Promise((r) => setImmediate(r)); };
    await fire();
    assert.equal(changed, 0);
    calls.answer = async () => [{ id: 'k1' }, { id: 'k2' }];
    await fire();
    assert.equal(changed, 1);
  } finally { window.addEventListener = saved; }
});

test('openableFleets reuses answers for 5 minutes by default', async () => {
  calls.answer = pages(1);
  useKey('k8');
  await openableFleets();
  await openableFleets();
  assert.equal(calls.log.filter(([, a]) => a?.endpointId === 'fleet.get').length, 1);
});

test('pool keeps order and never runs more than its limit at once', async () => {
  let running = 0;
  let most = 0;
  const answers = await pool([5, 1, 4, 2, 3, 0, 6], 3, async (n) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, n));
    running -= 1;
    return n * 10;
  });
  assert.deepEqual(answers, [50, 10, 40, 20, 30, 0, 60]);
  assert.equal(most, 3);
  assert.deepEqual(await pool([], 8, async () => 1), []);
});

test('toast puts failures in an alert region with a dismiss button, and successes in a status one', async () => {
  const { toast } = await import('../modbench/core.js?toast'); // a fresh copy: the regions are made on first use
  const made = [];
  const saved = document.createElement;
  document.createElement = (tag) => {
    const node = { tagName: tag, attrs: {}, children: [], className: '', textContent: '', listeners: {},
      setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, fn) { this.listeners[k] = fn; },
      append(...nodes) { this.children.push(...nodes); }, remove() { this.removed = true; } };
    made.push(node);
    return node;
  };
  try {
    toast('Saved.');
    toast('Nope.', 'bad');
  } finally { document.createElement = saved; }
  const status = made.find((n) => n.attrs.role === 'status');
  const alert = made.find((n) => n.attrs.role === 'alert');
  assert.equal(status.children[0].className, 'toast ok');
  const bad = alert.children[0];
  assert.equal(bad.className, 'toast bad');
  const close = bad.children.find((n) => n.tagName === 'button');
  close.listeners.click();
  assert.equal(bad.removed, true);
});

test('restartValue picks 1-1000 as text, never the current value', (t) => {
  for (const r of [0, 0.5, 0.9999]) {
    t.mock.method(Math, 'random', () => r);
    for (const current of [1, 500, 999, 1000, '1000', '7']) {
      const value = restartValue(current);
      assert.equal(typeof value, 'string');
      assert.ok(Number(value) >= 1 && Number(value) <= 1000, value);
      assert.notEqual(Number(value), Number(current));
    }
    for (const unknown of [undefined, null, '', 'x', 0, 5000]) assert.ok(Number(restartValue(unknown)) >= 1 && Number(restartValue(unknown)) <= 1000);
  }
  t.mock.method(Math, 'random', () => 0.9999);
  assert.equal(restartValue(undefined), '1000');
  assert.equal(restartValue(1000), '999');
  assert.equal(restartValue(999), '1000');
});
