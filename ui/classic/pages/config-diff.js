// Config read/write shapes, with no DOM, so it can be checked under plain Node.
//
// The API stores a config as a flat map of dotted keys to strings. The official dashboard
// JSON-parses each value on load (so "true" edits as a switch, "600" as a number) and turns
// every value back into a string on save. Config writes must be a flat map of string values
// holding only the changed keys, or the server answers 422; removed keys go to the delete
// endpoint as an array of names.

// Raw API config → flat map of typed values. Only numbers, booleans and null are parsed: a
// value holding JSON text for an object or a quoted string stays as written, so saving can
// never split it into new dotted keys or drop its quotes.
export function parseConfig(raw) {
  const out = flatten(raw ?? {});
  for (const [key, value] of Object.entries(out)) {
    try {
      const parsed = JSON.parse(value);
      if (parsed === null || typeof parsed === 'number' || typeof parsed === 'boolean') out[key] = parsed;
    } catch { /* plain text stays text */ }
  }
  return out;
}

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

// Edited config versus the one loaded → { set: { key: "string" } of changed or added keys,
// remove: [keys that are gone] }. Both sides go through the same flattening, so an unchanged
// value is never sent even if the server wrote it differently ("1.50" vs 1.5).
export function configDiff(original, edited) {
  const before = flatten(original);
  const after = flatten(edited);
  const set = {};
  for (const [key, value] of Object.entries(after)) {
    if (!Object.hasOwn(before, key) || toText(before[key]) !== toText(value)) set[key] = toText(value);
  }
  return { set, remove: Object.keys(before).filter((key) => !Object.hasOwn(after, key)) };
}
