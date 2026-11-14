// Station Control's config handling: typed live values read as the strings the editor and
// config.set use, and a save that fails halfway resends only what did not apply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configStrings, saveEdits } from '../stationcontrol/config.js';

test('configStrings turns the live API\'s typed values into strings', () => {
  assert.deepEqual(configStrings({ 'config.gateKeeperVolumes.officeLocked': true, 'config.player.brakeStrength': 600, 'config.x': 'text', 'config.n': null }),
    { 'config.gateKeeperVolumes.officeLocked': 'true', 'config.player.brakeStrength': '600', 'config.x': 'text', 'config.n': 'null' });
  assert.deepEqual(configStrings({ config: { stationConfig: { StationAnnouncement: 'hi' }, on: false } }),
    { 'config.stationConfig.StationAnnouncement': 'hi', 'config.on': 'false' });
  assert.deepEqual(configStrings(null), {});
  assert.deepEqual(configStrings('not an object'), {});
});

test('saveEdits sends string values to set and removed keys to delete', async () => {
  const current = { a: 'true', gone: '1' };
  const edits = new Map([['a', 'false'], ['b', '600'], ['gone', null]]);
  const sent = [];
  await saveEdits(current, edits, { save: async (set) => sent.push(['set', set]), remove: async (keys) => sent.push(['delete', keys]) });
  assert.deepEqual(sent, [['set', { a: 'false', b: '600' }], ['delete', ['gone']]]);
  assert.deepEqual(current, { a: 'false', b: '600' });
  assert.equal(edits.size, 0);
});

test('saveEdits keeps the applied set when delete fails, so a retry only deletes', async () => {
  const current = { a: 'true', gone: '1' };
  const edits = new Map([['a', 'false'], ['gone', null]]);
  const sent = [];
  const save = async (set) => sent.push(['set', set]);
  await assert.rejects(saveEdits(current, edits, { save, remove: async () => { throw new Error('422'); } }), /422/);
  assert.deepEqual(current, { a: 'false', gone: '1' });
  assert.deepEqual([...edits], [['gone', null]]);
  await saveEdits(current, edits, { save, remove: async (keys) => sent.push(['delete', keys]) });
  assert.deepEqual(sent, [['set', { a: 'false' }], ['delete', ['gone']]]);
  assert.deepEqual(current, { a: 'false' });
});

test('saveEdits changes nothing when set fails', async () => {
  const current = { a: 'true' };
  const edits = new Map([['a', 'false']]);
  await assert.rejects(saveEdits(current, edits, { save: async () => { throw new Error('no'); }, remove: async () => assert.fail('no delete') }));
  assert.deepEqual(current, { a: 'true' });
  assert.deepEqual([...edits], [['a', 'false']]);
});
