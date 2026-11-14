// Bulk Tools' pure logic (no DOM), so it can be checked under plain Node.
import { configStrings } from './config.js';

// The official dashboard restarts a station by writing this key. Restart is one of the
// additional options, so a template or a revert must never carry it.
export const RESTART = 'config.manualResetTrigger';
const clean = (map) => Object.fromEntries(Object.entries(map).filter(([key]) => key !== RESTART));

// Template text → flat map of strings. Either a JSON object, or one `key = value` per line
// (split at the first "="; blank lines and lines starting with # are skipped).
export function parseTemplate(text) {
  const source = String(text ?? '').trim();
  if (source.startsWith('{')) {
    const parsed = JSON.parse(source);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The template must be a JSON object of keys.');
    return clean(configStrings(parsed));
  }
  const out = {};
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at < 1) throw new Error(`Line ${index + 1} needs "key = value".`);
    out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return clean(out);
}

// Map → template text: lines, or JSON when a value would not survive a line (newline, edge spaces).
export function formatTemplate(map) {
  const entries = Object.entries(clean(map)).sort(([a], [b]) => a.localeCompare(b));
  if (entries.some(([, value]) => /[\r\n]/.test(value) || value !== value.trim())) return JSON.stringify(Object.fromEntries(entries), null, 2);
  return entries.map(([key, value]) => `${key} = ${value}`).join('\n');
}

// What to write so `current` ends up holding `wanted`: a Map of key → new string, or null to
// delete the key. `exact` also deletes keys that `wanted` lacks (a revert to a snapshot).
export function plan(current, wanted, exact = false) {
  const edits = new Map();
  for (const [key, value] of Object.entries(clean(wanted))) if (current[key] !== value) edits.set(key, value);
  if (exact) for (const key of Object.keys(clean(current))) if (!Object.hasOwn(wanted, key)) edits.set(key, null);
  return edits;
}

// Pasted usernames: split on newlines, commas, semicolons and tabs; duplicates (any case) dropped.
// Copied from classic's pages/role-bulk-parse.js.
export function parseNames(text) {
  const seen = new Set();
  return String(text).split(/[\n\r,;\t]/).map((name) => name.trim()).filter((name) => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// A failed write as a result row: refused (401 Invalid Permissions) or error.
export const outcome = (err) => (err?.refused ? ['refused', 'This key is not allowed to do this.'] : ['error', String(err?.message ?? err)]);

// Two plans (Maps from plan()) hold the same writes.
export const sameEdits = (a, b) => a.size === b.size && [...a].every(([key, value]) => b.has(key) && b.get(key) === value);
