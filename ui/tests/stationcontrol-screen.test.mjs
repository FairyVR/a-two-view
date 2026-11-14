// Station Control run in a fake DOM: a failed start offers Retry, and while the additional
// options are off the restart key is neither shown nor accepted in the settings editor.
import { calls } from './stub.mjs';
import { $, button, sent, settle } from './dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restartValue } from '../stationcontrol/config.js';

const ok = (data) => ({ ok: true, status: 200, data });
let listFails = true;
calls.answer = async (name, args) => {
  if (name === 'credentials_list') return [{ id: 'k1', label: 'one' }];
  if (name === 'settings_get') return { additionalOptions: false };
  const { endpointId } = args;
  if (endpointId === 'fleet.list') return listFails ? { ok: false, status: 500, data: { detail: 'boom' } } : ok({ items: [{ fleet_id: 'A' }], page: { pages: 1 } });
  if (endpointId === 'fleet.get') return ok({ fleet_id: 'A', stations: [{ station_id: 's1', online: true }] });
  if (endpointId === 'station.get') return ok({ station_id: 's1', online: true });
  if (endpointId === 'station.config.get') return ok({ 'config.manualResetTrigger': '5', 'config.x': 'a' });
  return ok({ items: [] });
};
location.pathname = '/stationcontrol/index.html';
await import('../stationcontrol/main.js');
await settle();

test('restartValue gives a string 1-1000 that differs from the current value', () => {
  for (const r of [0, 0.5, 0.999999]) {
    for (const now of ['1', '500', '1000']) {
      const value = restartValue(now, () => r);
      assert.notEqual(value, now);
      assert.ok(/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 1000, value);
    }
  }
  assert.equal(restartValue('1000', () => 0.999999), '999');
  assert.equal(restartValue('1', () => 0), '2');
  assert.equal(restartValue(undefined, () => 0.999999), '1000'); // unknown: any of 1-1000
  assert.equal(restartValue('not a number', () => 0), '1');
});

test('a failed start shows the error with Retry, and Retry loads', async () => {
  assert.match($('case').textContent, /The API answered 500/);
  listFails = false;
  await button($('case'), 'Retry').click();
  for (let i = 0; i < 5; i++) await settle();
  assert.match($('case').textContent, /config\.x/);
});

test('with additional options off, config.manualResetTrigger is hidden and refused', async () => {
  assert.doesNotMatch($('case').textContent, /manualResetTrigger/);
  $('case').find((node) => node.attrs['aria-label'] === 'New setting key').value = 'config.manualResetTrigger';
  await button($('case'), 'Add').click();
  assert.doesNotMatch($('case').textContent, /manualResetTrigger/);
  assert.match($('toasts').textContent, /additional options/);
  assert.ok(sent().every(([id]) => id !== 'station.config.set'));
});
