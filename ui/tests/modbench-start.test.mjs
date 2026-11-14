// Mod Bench start-up: a failure takes the case area with a Retry button, and Retry starts again.
import { calls } from './stub.mjs';
import { $, button, settle } from './dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

let down = true;
calls.answer = async (name, args) => {
  if (name === 'credentials_list') return [{ id: 'k1', label: 'one' }];
  if (args.endpointId === 'fleet.list') {
    if (down) throw 'network down';
    return { ok: true, status: 200, data: { items: [{ fleet_id: 'A' }], page: { pages: 1 } } };
  }
  return { ok: true, status: 200, data: { items: [] } };
};
await import('../modbench/main.js');
await settle();

test('a start-up failure shows the error and a Retry that works', async () => {
  assert.match($('case').textContent, /network down/);
  const retry = button($('case'), 'Retry');
  assert.ok(retry);
  down = false;
  await retry.click();
  await settle();
  assert.equal(button($('case'), 'Retry'), undefined);
  assert.doesNotMatch($('case').textContent, /network down/);
});
