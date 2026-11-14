// Bulk Tools: template parsing, the write plan (never the restart key), and name parsing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RESTART, formatTemplate, outcome, parseNames, parseTemplate, plan, sameEdits } from '../bulktools/logic.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the copied config.js and tools.css have not drifted', () => {
  assert.equal(read('bulktools/config.js'), read('stationcontrol/config.js'));
  assert.equal(read('fleetsetup/config.js'), read('stationcontrol/config.js'));
  assert.equal(read('fleetsetup/tools.css'), read('bulktools/tools.css'));
});

test('parseTemplate reads key = value lines, splitting at the first "="', () => {
  assert.deepEqual(parseTemplate('# comment\n a.b = 1 \n\nc=x=y\nd ='), { 'a.b': '1', c: 'x=y', d: '' });
  assert.throws(() => parseTemplate('no equals here'), /Line 1/);
  assert.throws(() => parseTemplate('= value'), /Line 1/);
});

test('parseTemplate reads JSON, as strings, and rejects non-objects', () => {
  assert.deepEqual(parseTemplate('{"a": true, "b": 600, "c": {"d": "x"}}'), { a: 'true', b: '600', 'c.d': 'x' });
  assert.throws(() => parseTemplate('{"a": '), SyntaxError);
  assert.throws(() => parseTemplate('[1]'), /JSON object|needs/);
});

test('the restart key never survives into a template', () => {
  assert.deepEqual(parseTemplate(`${RESTART} = 5\na = 1`), { a: '1' });
  assert.deepEqual(parseTemplate(JSON.stringify({ [RESTART]: '5', a: '1' })), { a: '1' });
  assert.equal(formatTemplate({ [RESTART]: '5', b: '2', a: '1' }), 'a = 1\nb = 2');
});

test('formatTemplate falls back to JSON when a value would not survive a line', () => {
  const map = { a: 'line one\nline two', b: ' padded ' };
  const text = formatTemplate(map);
  assert.ok(text.startsWith('{'));
  assert.deepEqual(parseTemplate(text), map);
  assert.deepEqual(parseTemplate(formatTemplate({ x: 'a=b', y: 'true' })), { x: 'a=b', y: 'true' });
});

test('plan sends only keys that differ, and deletes only for an exact revert', () => {
  const current = { a: '1', b: '2', extra: 'x', [RESTART]: '9' };
  assert.deepEqual([...plan(current, { a: '1', b: '3', c: '4' })], [['b', '3'], ['c', '4']]);
  assert.deepEqual([...plan(current, { a: '1', b: '2' }, true)], [['extra', null]]);
  // The restart key is neither set nor deleted, whichever side holds it.
  assert.deepEqual([...plan({}, { [RESTART]: '1' })], []);
  assert.deepEqual([...plan({ [RESTART]: '1' }, {}, true)], []);
});

test('parseNames splits on separators and drops duplicates in any case', () => {
  assert.deepEqual(parseNames('Nova\nrook, NOVA;\tMallory\r\n\n  '), ['Nova', 'rook', 'Mallory']);
  assert.deepEqual(parseNames(''), []);
});

test('outcome tells refused from other errors', () => {
  assert.equal(outcome(Object.assign(new Error('x'), { refused: true }))[0], 'refused');
  assert.deepEqual(outcome(new Error('boom')), ['error', 'boom']);
});

test('sameEdits compares the writes two plans would send', () => {
  assert.equal(sameEdits(new Map([['a', '1'], ['b', null]]), new Map([['b', null], ['a', '1']])), true);
  assert.equal(sameEdits(new Map([['a', '1']]), new Map([['a', '2']])), false);
  assert.equal(sameEdits(new Map([['a', null]]), new Map([['a', null], ['b', null]])), false);
});
