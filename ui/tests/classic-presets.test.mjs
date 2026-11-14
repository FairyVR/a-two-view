// classic/presets.js: the Custom preset is read back safely from storage.
import { reset } from './stub.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { prefs } from '../classic/lib.js';
import { currentPreset, customPreset, presetId, saveCustomPreset } from '../classic/presets.js';

beforeEach(reset);

test('the Custom preset round-trips tabs, landing and names', () => {
  saveCustomPreset({ tabs: ['players', 'roles'], landing: 'roles', labels: { players: 'People' } });
  prefs.set('preset', 'custom');
  assert.equal(presetId(), 'custom');
  assert.deepEqual(currentPreset(), { label: 'Custom', tabs: ['players', 'roles'], landing: 'roles', labels: { players: 'People' } });
});

test('an unreadable or odd Custom preset falls back to the full tab list', () => {
  prefs.set('customPreset', '{oops');
  assert.deepEqual(customPreset(), { label: 'Custom', tabs: null, landing: null, labels: {} });
  prefs.set('customPreset', JSON.stringify({ tabs: ['players', 3], landing: 7, labels: { roles: '  ', players: 5, events: 'Games' } }));
  assert.deepEqual(customPreset(), { label: 'Custom', tabs: ['players'], landing: null, labels: { events: 'Games' } });
});

test('an unknown preset id means the full dashboard', () => {
  prefs.set('preset', 'nope');
  assert.equal(presetId(), 'full');
  assert.equal(currentPreset().tabs, null);
});
