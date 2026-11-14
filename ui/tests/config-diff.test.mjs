// station.config.set / fleet.config.set bodies: a flat dotted-key map, string values, changed
// keys only; removed keys go to *.config.delete as an array (AGENTS.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configDiff, flatten, parseConfig, toText } from '../classic/pages/config-diff.js';

test('parseConfig types numbers, booleans and null, and leaves other text alone', () => {
  assert.deepEqual(parseConfig({ a: 'true', b: '600', c: '-12.5', d: 'null', e: 'hello', f: '{"x":1}', g: '"quoted"' }),
    { a: true, b: 600, c: -12.5, d: null, e: 'hello', f: '{"x":1}', g: '"quoted"' });
});

test('parseConfig accepts the typed values the live API sends', () => {
  assert.deepEqual(parseConfig({ a: true, b: 600, c: 'x' }), { a: true, b: 600, c: 'x' });
});

test('parseConfig flattens nested objects into dotted keys', () => {
  assert.deepEqual(parseConfig({ config: { player: { brakeStrength: '600' } } }), { 'config.player.brakeStrength': 600 });
  assert.deepEqual(parseConfig(null), {});
});

test('flatten keeps arrays and empty objects whole and drops undefined', () => {
  assert.deepEqual(flatten({ a: [1, 2], b: {}, c: { d: 1 }, e: undefined }), { a: [1, 2], b: {}, 'c.d': 1 });
});

test('toText stringifies everything except strings', () => {
  assert.equal(toText('x'), 'x');
  assert.equal(toText(true), 'true');
  assert.equal(toText(1.5), '1.5');
  assert.equal(toText(null), 'null');
});

test('configDiff sends only changed and added keys, all as strings', () => {
  const original = parseConfig({ keep: 'same', flip: 'false', num: '600', gone: 'x' });
  const edited = { ...original, flip: true, num: 700, added: 'new' };
  delete edited.gone;
  const { set, remove } = configDiff(original, edited);
  assert.deepEqual(set, { flip: 'true', num: '700', added: 'new' });
  assert.deepEqual(remove, ['gone']);
  for (const value of Object.values(set)) assert.equal(typeof value, 'string');
});

test('configDiff does not resend a value the server wrote differently ("1.50" vs 1.5)', () => {
  const original = parseConfig({ speed: '1.50' });
  assert.deepEqual(configDiff(original, { speed: 1.5 }), { set: {}, remove: [] });
});

test('configDiff output is flat: a nested edit becomes dotted keys, never an object', () => {
  const { set } = configDiff({}, { config: { stationConfig: { StationAnnouncement: 'hi' } } });
  assert.deepEqual(set, { 'config.stationConfig.StationAnnouncement': 'hi' });
});

test('configDiff of identical configs is empty', () => {
  const cfg = parseConfig({ a: 'true', b: 'text' });
  assert.deepEqual(configDiff(cfg, structuredClone(cfg)), { set: {}, remove: [] });
});
