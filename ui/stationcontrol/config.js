// Config shapes, with no DOM, so they can be checked under plain Node. Copied from classic's
// pages/config-diff.js (packs stay self-contained).
//
// The live API answers with typed values (true, 600) and may nest; the editor works on a flat
// map of dotted keys to strings, which is also what config.set takes.

// Nested object → flat dotted-key map. Arrays and empty objects stay whole values.
export function flatten(value, prefix = '', out = {}) {
  for (const [key, item] of Object.entries(value ?? {})) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (item === undefined) continue;
    if (item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length) flatten(item, name, out);
    else out[name] = item;
  }
  return out;
}

export const toText = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

// Raw API config → flat map of strings, so `true` and "true" both read as "true".
export const configStrings = (raw) => Object.fromEntries(Object.entries(flatten(raw && typeof raw === 'object' ? raw : {}))
  .map(([key, value]) => [key, toText(value)]));

// Saves staged `edits` (key → string, or null to remove the override): set, then delete. Each
// step that succeeds moves into `current` and leaves `edits`, so a retry after a failure sends
// only what the server has not taken yet.
export async function saveEdits(current, edits, { save, remove }) {
  const set = Object.fromEntries([...edits].filter(([, value]) => value != null));
  if (Object.keys(set).length) {
    await save(set);
    for (const [key, value] of Object.entries(set)) { current[key] = value; edits.delete(key); }
  }
  const gone = [...edits].filter(([, value]) => value == null).map(([key]) => key);
  const overridden = gone.filter((key) => current[key] != null);
  if (overridden.length) await remove(overridden);
  for (const key of gone) { delete current[key]; edits.delete(key); }
}

// The official dashboard restarts a station by setting config.manualResetTrigger to a random
// "1".."1000". Setting the value it already has changes nothing, so skip `current` when known.
export function restartValue(current, random = Math.random) {
  const now = Number(current);
  const known = Number.isInteger(now) && now >= 1 && now <= 1000;
  const pick = 1 + Math.floor(random() * (known ? 999 : 1000));
  return String(known && pick >= now ? pick + 1 : pick);
}
