import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PERMISSIONS, permissionGroup } from '../classic/pages/role-permissions.js';
import { parseNames } from '../classic/pages/role-bulk-parse.js';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('PERMISSIONS has no blanks or duplicates', () => {
  assert.ok(PERMISSIONS.length > 40);
  assert.ok(PERMISSIONS.every(Boolean));
  assert.equal(new Set(PERMISSIONS).size, PERMISSIONS.length);
  assert.ok(PERMISSIONS.includes('admin') && PERMISSIONS.includes('level_editor'));
});

test('permissionGroup sorts scopes into the editor groups', () => {
  assert.equal(permissionGroup('admin'), 'Full control');
  assert.equal(permissionGroup('global:level_editor'), 'Level Editor');
  assert.equal(permissionGroup('level_editor'), 'Level Editor');
  assert.equal(permissionGroup('global:fleet:create'), 'Global');
  assert.equal(permissionGroup('self:key:create'), 'Global');
  assert.equal(permissionGroup('fleet_report:read'), 'Reports');
  assert.equal(permissionGroup('fleet:join'), 'Fleet');
  assert.equal(permissionGroup('station:read'), 'Stations');
  assert.equal(permissionGroup('station_config:write'), 'Config');
  assert.equal(permissionGroup('record_entry:write'), 'Config');
  assert.equal(permissionGroup('user_ban:write'), 'Moderation');
  assert.equal(permissionGroup('server_event:read'), 'Server events');
  assert.equal(permissionGroup('user_roles:write'), 'Roles and players');
  assert.equal(permissionGroup('key_holder_office'), 'In-game');
});

// Roster keeps its own copy of the scope list (packs are self-contained); it must not drift.
test("roster's PERMISSIONS list matches classic's", () => {
  const scopes = (text) => text.match(/PERMISSIONS = `([^`]*)`/)[1].split(/\s+/);
  assert.deepEqual(scopes(source('roster/main.js')), scopes(source('classic/pages/role-permissions.js')));
});

test('parseNames splits on newlines, CRLF, commas, semicolons and tabs, trimming blanks', () => {
  assert.deepEqual(parseNames(' alice,bob;\tcarol\r\ndave\n\n, '), ['alice', 'bob', 'carol', 'dave']);
  assert.deepEqual(parseNames(''), []);
});

test('parseNames drops repeats case-insensitively, keeping the first spelling', () => {
  assert.deepEqual(parseNames('Bob\nbob\nBOB\nann'), ['Bob', 'ann']);
});

// Roster keeps its own copy of classic's parseNames; it must behave the same.
const rosterParseNames = new Function(`${source('roster/main.js').match(/^function parseNames[\s\S]*?^}$/m)[0]}\nreturn parseNames;`)();
test("roster's parseNames splits and dedupes like classic's", () => {
  for (const text of ['Bob\nbob\nann', ' alice,bob;\tcarol\r\ndave\n\n, ', '']) assert.deepEqual(rosterParseNames(text), parseNames(text));
});
