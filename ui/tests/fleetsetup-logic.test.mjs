// Fleet Setup: the config diff, role matching, the name rule and the branding body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandingEdits, configRows, editsFor, rolePlan, validName } from '../fleetsetup/logic.js';

test('configRows lists add, change and remove, never the restart key', () => {
  const rows = configRows({ a: '1', b: '2', same: 'x', 'config.manualResetTrigger': '5' }, { b: '3', same: 'x', gone: 'y' });
  assert.deepEqual(rows.map(({ key, kind }) => [key, kind]), [['a', 'add'], ['b', 'change'], ['gone', 'remove']]);
  assert.deepEqual([...editsFor(rows)], [['a', '1'], ['b', '2'], ['gone', null]]);
});

test('rolePlan matches by trimmed name in any case and compares permissions as sets', () => {
  const source = [
    { role_name: 'Moderator', permissions: ['user_ban:write', 'user_mute'] },
    { role_name: 'Admin', permissions: ['admin'] },
    { role_name: 'Host', permissions: ['b', 'a', 'a'] },
  ];
  const target = [
    { role_id: 't1', role_name: ' moderator ', permissions: ['user_ban:write', 'user_kick'] },
    { role_id: 't2', role_name: 'host', permissions: ['a', 'b'] },
  ];
  const [mod, admin, host] = rolePlan(source, target);
  assert.equal(mod.kind, 'update');
  assert.equal(mod.match.role_id, 't1');
  assert.deepEqual(mod.add, ['user_mute']);
  assert.deepEqual(mod.drop, ['user_kick']);
  assert.equal(admin.kind, 'create');
  assert.deepEqual(admin.add, ['admin']);
  assert.equal(host.kind, 'same');
  assert.deepEqual(host.permissions, ['b', 'a']);
  assert.deepEqual(rolePlan(null, null), []);
});

test('rolePlan sends nothing for a name either fleet holds twice', () => {
  const twice = [{ role_name: 'Mod', permissions: [] }, { role_name: 'mod ', permissions: ['a'] }];
  assert.deepEqual(rolePlan([{ role_name: 'Mod', permissions: ['a'] }], twice).map((row) => row.kind), ['ambiguous']);
  assert.deepEqual(rolePlan(twice, []).map((row) => row.kind), ['ambiguous', 'ambiguous']);
});

test('validName follows classic: longer than 3, shorter than 25', () => {
  assert.equal(validName('abc'), false);
  assert.equal(validName('abcd'), true);
  assert.equal(validName('x'.repeat(24)), true);
  assert.equal(validName('x'.repeat(25)), false);
});

test('brandingEdits sends only changed keys, reading missing switches as off', () => {
  const config = { primary_color: '#ff0000', is_public: 'true' };
  const untouched = { description: '', logo: '', primary_color: '#ff0000', secondary_color: '', is_public: 'true', is_whitelist: 'false' };
  assert.deepEqual(brandingEdits(config, untouched), {});
  assert.deepEqual(brandingEdits(config, { ...untouched, is_public: 'false', is_whitelist: 'true', logo: 'https://x.invalid/l.png' }),
    { is_public: 'false', is_whitelist: 'true', logo: 'https://x.invalid/l.png' });
});
