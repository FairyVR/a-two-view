// The pack contract, checked from source text: packs call only granted commands, and every
// endpoint id they name exists in the registry (routes live only in endpoints.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = fileURLToPath(new URL('..', import.meta.url));
const root = join(ui, '..');
const scripts = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? scripts(path) : name.endsWith('.js') ? [path] : [];
});
const packs = readdirSync(ui).filter((name) => !name.startsWith('_') && name !== 'tests' && statSync(join(ui, name)).isDirectory());
const packFiles = packs.flatMap((pack) => scripts(join(ui, pack)).map((path) => [path.slice(ui.length), readFileSync(path, 'utf8')]));

test('packs invoke only commands granted in capabilities/pack.json', () => {
  const granted = new Set(JSON.parse(readFileSync(join(root, 'crates/app/capabilities/pack.json'), 'utf8')).permissions
    .map((perm) => perm.replace(/^allow-/, '').replaceAll('-', '_')));
  for (const [file, text] of packFiles) {
    for (const [, name] of text.matchAll(/invoke\(\s*'([a-z_]+)'/g)) assert.ok(granted.has(name), `${file} invokes ${name}`);
  }
});

test('every endpoint id a pack names is in endpoints.json', () => {
  const registry = JSON.parse(readFileSync(join(root, 'crates/core/endpoints.json'), 'utf8'));
  const ids = new Set((Array.isArray(registry) ? registry : registry.endpoints).map((e) => e.id));
  const named = /(?:\bapi|canRead|knownSettings|latestNetvars|nameSearch)\(\s*'([^']+)'|\[\['([a-zA-Z]+\.[a-zA-Z.]+)',/g;
  let seen = 0;
  for (const [file, text] of packFiles) {
    for (const match of text.matchAll(named)) {
      seen += 1;
      const id = match[1] ?? match[2];
      assert.ok(ids.has(id), `${file} names unknown endpoint ${id}`);
    }
  }
  assert.ok(seen > 50, `only found ${seen} endpoint ids; is the pattern stale?`);
});

test('packs build no API paths and set no HTML from strings', () => {
  for (const [file, text] of packFiles) {
    assert.doesNotMatch(text, /['"`]\/v[123]\//, `${file} hardcodes an API path`);
    assert.doesNotMatch(text, /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/, `${file} writes HTML`);
  }
});
