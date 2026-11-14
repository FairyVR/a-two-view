// Fleet Setup's pure logic (no DOM), so it can be checked under plain Node.
const list = (value) => (Array.isArray(value) ? value : []);

// A station key (the official restart trigger); never copied, even if a fleet config holds it.
const RESTART = 'config.manualResetTrigger';

// Source config versus target config (both flat maps of strings) → one row per key that
// differs: 'add' (target lacks it), 'change', or 'remove' (only the target has it).
export function configRows(source, target) {
  const keys = [...new Set([...Object.keys(source), ...Object.keys(target)])].filter((key) => key !== RESTART).sort();
  return keys.flatMap((key) => {
    const from = source[key];
    const to = target[key];
    if (from === to) return [];
    return [{ key, from, to, kind: from === undefined ? 'remove' : to === undefined ? 'add' : 'change' }];
  });
}

// Chosen rows → the edits saveEdits takes: key → source value, or null to delete.
export const editsFor = (rows) => new Map(rows.map((row) => [row.key, row.kind === 'remove' ? null : row.from]));

const norm = (name) => String(name ?? '').trim().toLowerCase();
const same = (a, b) => a.length === b.length && a.every((p) => b.includes(p));

// Each source role against the target's roles, matched by name (trimmed, any case):
// 'create' when the target has none, 'update' when its permissions differ, 'same' otherwise,
// and 'ambiguous' when either fleet has more than one role of that name (nothing is sent).
export function rolePlan(sourceRoles, targetRoles) {
  const named = (roles, role) => list(roles).filter((other) => norm(other.role_name) === norm(role.role_name));
  return list(sourceRoles).map((role) => {
    const permissions = [...new Set(list(role.permissions))];
    const matches = named(targetRoles, role);
    if (matches.length > 1 || named(sourceRoles, role).length > 1) return { role, permissions, kind: 'ambiguous', add: [], drop: [] };
    const [match] = matches;
    if (!match) return { role, permissions, kind: 'create', add: permissions, drop: [] };
    const have = list(match.permissions);
    return { role, permissions, match, kind: same(permissions, have) ? 'same' : 'update',
      add: permissions.filter((p) => !have.includes(p)), drop: have.filter((p) => !permissions.includes(p)) };
  });
}

// Classic's fleet-name rule (admin-settings.js): longer than 3 and shorter than 25 characters.
export const validName = (name) => name.length > 3 && name.length < 25;

// Branding keys in fleet config, as classic's "Privacy and Colors" section edits them.
// A missing switch reads as off and a missing text as empty, as classic shows them, so opening
// the form and saving it unchanged sends nothing.
export const SWITCHES = ['is_public', 'is_whitelist'];
export const TEXTS = ['description', 'logo', 'primary_color', 'secondary_color'];
export const isColor = (value) => /^#[0-9a-f]{6}$/i.test(value ?? '');
export const shown = (config, key) => config[key] ?? (SWITCHES.includes(key) ? 'false' : '');

// Branding form values (strings) versus the loaded config → the fleet.config.set body.
export function brandingEdits(config, form) {
  return Object.fromEntries([...SWITCHES, ...TEXTS].filter((key) => key in form && form[key] !== shown(config, key)).map((key) => [key, form[key]]));
}
