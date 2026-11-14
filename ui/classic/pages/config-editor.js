// The config editor shared by the Customization pages (fleet, station, event). It mirrors the
// official dashboard's config editor component: accordion sections, then "Edit Raw JSON" and
// the config as JSON. Layout notes: A2-View-Vault/Design/Pages/Config.md.
//
//   configEditor({ type, load, save, remove, netvars, fresh, onsaved, onchange }) → HTMLElement
//
//   type          'fleet' | 'station' | 'event'. 'fleet' adds the Privacy and Colors section.
//   load()        → Promise of the config as the API returns it (a flat map of string values).
//   save(set)     → Promise. Gets { "dotted.key": "string" } of changed and added keys only, and
//                   is only called when there are some: pass it on as the *.config.set body.
//   remove(keys)  → Promise. Gets the array of removed key names, only when there are some:
//                   pass it on as the *.config.delete body.
//   netvars()     optional → Promise of the latest "netvars" server event's data
//                   ({ config, loadedGamemodes }) or null; feeds Config NetVars and the gamemode
//                   overrides. `stationNetvars(stationId)` and `fleetNetvars(fleetId)` below are two.
//   fresh()       the page's freshness check; nothing is drawn after it turns false.
//   onsaved()     optional, called after a successful save, once the editor has reloaded.
//   onchange(cfg) optional, called with the edited flat config after loading and on every edit.
//
// The node holds its own Save button and status line. The write rules (flat map, string values,
// changed keys only) live in config-diff.js.
import { api, confirmDialog, failure, h, icon, list, loadingBar } from '../lib.js';
import { configDiff, flatten, parseConfig, toText } from './config-diff.js';

// The latest netvars server event of a station, or of the whole fleet, parsed.
async function latestNetvars(endpointId, params) {
  const data = await api(endpointId, { ...params, event_type: 'netvars', page_size: 1 });
  // The server filters by type; the check guards against an answer that did not.
  const item = list(data?.items).find((event) => !event?.event_type || event.event_type === 'netvars');
  if (!item) return null;
  return typeof item.event_data === 'string' ? JSON.parse(item.event_data) : item.event_data;
}
export const stationNetvars = (stationId) => latestNetvars('events.station', { stationId });
export const fleetNetvars = (fleetId) => latestNetvars('events.fleet', { fleetId });

const BOARDS = [
  [['Landing pad triboard left: sides', 'Driftplex east triboard: sides'], 3],
  [['Landing pad triboard left: center', 'Driftplex east triboard: center'], 4],
  [['Driftball center: left'], 5],
  [['Driftball center: right'], 6],
  [['Driftball ramp triboard: sides', 'Driftplex west triboard: sides'], 7],
  [['Driftball ramp triboard: center', 'Driftplex west triboard: center'], 8],
  [['Driftball large promo board'], 10],
  [['Driftplex large promo boards'], 12],
  [['Driftplex lab front board'], 13],
  [['Club large promo board'], 14],
];
const SPACES = [
  ['circuitlounge', 'Circuit Lounge', 'config.gateKeeperVolumes.circuitLoungeLocked'],
  ['driftplex', 'Driftplex', 'config.gateKeeperVolumes.driftplexLocked'],
  ['complex', 'Fieldhouse', 'config.gateKeeperVolumes.complexLocked'],
  ['office', "Dave's Office", 'config.gateKeeperVolumes.officeLocked'],
];
const GAMEMODE = (mode) => `loadedgamemodes.${mode}.modulestate.dashboardconfigoverrides`;

const pretty = (key) => key.split('.').at(-1).replace(/\b\w/g, (c) => c.toUpperCase()).replace(/([a-z])([A-Z])/g, '$1 $2');
const lower = (value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key.toLowerCase(), lower(item)])) : value);
const note = (text) => h('p', { class: 'config-note', text });
const removeButton = (label, onclick) =>
  h('button', { class: 'btn btn-sm ghost-error', type: 'button', text: 'X', 'aria-label': `Remove ${label}`, title: `Remove ${label}`,
    onclick });

// Netvars as the official editor lists them: "config.<path>" → default value, where a leaf
// is either a plain value or { value, minValue, maxValue }.
function netvarList(config) {
  const out = {};
  const walk = (value, name) => {
    for (const [key, item] of Object.entries(value ?? {})) {
      const path = `${name}.${key}`;
      const ranged = item && typeof item === 'object' && Object.hasOwn(item, 'value');
      if (item && typeof item === 'object' && !Array.isArray(item) && !ranged) walk(item, path);
      else out[path] = ranged ? item.value : item;
    }
  };
  walk(config, 'config');
  return out;
}

// Gamemode → [{ key, def, name }] from the netvars' loadedGamemodes defaults. Keys are lower case.
function gamemodeList(loaded) {
  const out = {};
  for (const [mode, data] of Object.entries(lower(loaded) ?? {})) {
    const defaults = data?.modulestate?.defaultconfig;
    if (!defaults || typeof defaults !== 'object') continue;
    const entries = Object.entries(flatten(defaults)).map(([path, def]) => ({ key: `${GAMEMODE(mode)}.${path}`, def, name: path }));
    if (entries.length) out[mode] = entries;
  }
  return out;
}

function switchInput(label, checked, onchange, focus) {
  const input = h('input', { type: 'checkbox', role: 'switch', 'data-focus': focus });
  input.checked = checked;
  input.addEventListener('change', () => onchange(input.checked));
  return h('label', { class: 'toggle' }, input, label);
}

// One value, edited as its default's type: a number box, a switch, or text. `focus` names it
// for draw(), so a set() that redraws keeps it focused.
function valueInput(label, kind, value, set, focus) {
  if (kind === 'boolean') {
    const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, 'data-focus': focus });
    input.checked = value === true || value === 'true';
    input.addEventListener('change', () => set(input.checked));
    return h('label', { class: 'toggle' }, input);
  }
  const number = kind === 'number';
  const input = h('input', {
    class: `input ${number ? 'config-number' : ''}`, type: number ? 'number' : 'text', step: number ? 'any' : null, 'aria-label': label,
    'data-focus': focus,
  });
  input.value = value == null ? '' : toText(value);
  input.addEventListener('input', () => set(number && input.value !== '' ? Number(input.value) : input.value));
  return input;
}

export function configEditor({ type, load, save, remove, netvars, fresh, onsaved, onchange }) {
  let original = {};
  let config = {};
  let vars = {};
  let gamemodes = {};
  let raw = false;
  let rawValid = true; // false while the raw JSON box holds text that is not a key map
  let picked = '';
  let copied = null;
  let modeQuery = ''; // gamemode search
  let paramQuery = ''; // parameter search in the picked gamemode
  let onlyChanged = false;
  const open = new Set();
  const status = h('div', { role: 'status' });
  const json = h('pre');
  const body = h('div', { class: 'config-body' });
  const saveButton = h('button', { class: 'btn btn-lg ghost-primary config-save', type: 'button', text: 'Save', onclick: submit });
  const node = h('div', { class: 'config-editor' }, saveButton, status, body);

  const changed = () => {
    json.textContent = JSON.stringify(config, null, 2);
    onchange?.(config);
  };
  // Redraws keep open sections and the focused control (and its caret, so typing carries on),
  // so a switch can be used by keyboard and a box can redraw as it is typed in.
  const draw = () => {
    const active = document.activeElement;
    const focus = active?.dataset?.focus;
    const { selectionStart: start, selectionEnd: end } = active ?? {}; // null on number boxes and switches
    body.replaceChildren(...(raw ? rawView() : fullView()));
    const next = focus && body.querySelector(`[data-focus="${CSS.escape(focus)}"]`);
    next?.focus();
    if (next && start != null) next.setSelectionRange(start, end);
  };
  const set = (key, value, redraw) => {
    config[key] = value;
    changed();
    if (redraw) draw();
  };
  const drop = (key) => {
    delete config[key];
    changed();
    draw();
  };
  const text = (key, props = {}) => {
    const input = h(props.rows ? 'textarea' : 'input', { class: props.rows ? 'textarea' : 'input', type: props.rows ? null : 'text', ...props });
    input.value = config[key] == null ? '' : toText(config[key]);
    input.addEventListener('input', () => set(key, input.value));
    return input;
  };
  const section = (id, glyph, title, ...content) => {
    const details = h('details', { class: 'card config-section' },
      h('summary', {}, icon(glyph), h('span', { class: 'h3', text: title })), h('div', { class: 'config-content' }, ...content));
    details.open = open.has(id);
    details.addEventListener('toggle', () => (details.open ? open.add(id) : open.delete(id)));
    return details;
  };

  function privacyText() {
    const join = ['the ', h('code', { text: 'fleet:join' }), ' permission'];
    const allow = config.is_allowlist || config.is_whitelist;
    const search = 'if they search for the exact station name in the server browser in game.';
    if (config.is_public) {
      return allow ? ['Stations in this fleet will be visible to players who have ', ...join, '.']
        : ['Stations in this fleet will be visible to everyone.'];
    }
    return allow
      ? ['Stations in this fleet will be joinable by players with ', ...join, `, but will only be visible ${search}`]
      : [`Stations in this fleet will be joinable by everyone, but will only show up ${search}`];
  }

  function color(title, key) {
    const picker = h('input', { class: 'input config-swatch', type: 'color', 'aria-label': title });
    const field = text(key, { 'aria-label': `${title} hex` });
    const sync = () => { picker.value = /^#[0-9a-f]{6}$/i.test(field.value) ? field.value : '#000000'; };
    sync();
    field.addEventListener('input', sync);
    picker.addEventListener('input', () => { field.value = picker.value; set(key, picker.value); });
    return h('div', {}, h('div', { class: 'h4', text: title }), h('div', { class: 'config-color' }, picker, field));
  }

  const privacy = () => section('privacy', 'palette', 'Privacy and Colors',
    h('div', { class: 'config-stack' }, h('div', { class: 'h4', text: 'Privacy' }),
      switchInput('Publicly Visible', !!config.is_public, (on) => set('is_public', on, true), 'is_public'),
      note('If disabled, stations in this fleet will only show up in game for users who search for the exact name of the station. '
        + '(e.g. public=off is an "unlisted" mode)'),
      switchInput('Allowlist-only Fleet', !!config.is_whitelist, (on) => set('is_whitelist', on, true), 'is_whitelist'),
      config.is_whitelist && note('Configure allowlisted players on the Users tab'),
      h('aside', { class: 'config-alert' }, h('p', {}, ...privacyText()))),
    h('label', { class: 'field' }, h('span', { class: 'h4', text: 'Fleet Description' }),
      text('description', { rows: 4, placeholder: 'Enter a message to the fleet.' })),
    h('label', { class: 'field' }, h('span', { class: 'h4', text: 'Logo URL' }), text('logo')),
    color('Primary Color', 'primary_color'),
    color('Secondary Color', 'secondary_color'));

  const boards = () => section('boards', 'sign-text', 'Board Customization',
    h('div', { class: 'h4', text: 'District Information Boards' }),
    ...BOARDS.map(([lines, n]) => h('label', { class: 'field' }, lines.map((line) => h('span', { text: line })),
      text(`config.stationConfig.BoardTextureUrl${n}`, { placeholder: 'Image URL' }))));

  const spaces = () => section('vip', 'crown', 'VIP Spaces',
    note('Toggle whether spaces are locked, or remove them from config'),
    ...SPACES.map(([id, label, key]) => h('div', { class: 'config-row' },
      switchInput(label, config[key] === true, (on) => set(key, on, true), key),
      config[key] === true && h('span', { class: 'config-small' },
        '(Can be entered by those with the ', h('code', { text: `key_holder_${id}` }), ' permission)'),
      Object.hasOwn(config, key) && h('span', { class: 'grow' }),
      Object.hasOwn(config, key) && removeButton(label, () => drop(key)))));

  // Every gamemode override key in the draft, loaded gamemode or not.
  const overrideKeys = () => Object.keys(config).filter((key) => /^loadedgamemodes\.[^.]+\.modulestate\.dashboardconfigoverrides\./i.test(key));
  const changedIn = (mode) => gamemodes[mode].filter((entry) => Object.hasOwn(config, entry.key)).length;

  function gamemodeTable(mode) {
    const entries = gamemodes[mode];
    const query = paramQuery.trim().toLowerCase();
    const shown = entries.filter((entry) => (!onlyChanged || Object.hasOwn(config, entry.key))
      && (!query || entry.name.toLowerCase().includes(query)));
    const rows = shown.map((entry) => {
      const overridden = Object.hasOwn(config, entry.key);
      const value = overridden ? config[entry.key] : entry.def;
      return h('tr', { class: overridden ? 'config-overridden' : null },
        h('td', {}, h('span', { class: 'config-param', text: entry.name }), overridden && h('span', { class: 'chip ok config-pill', text: 'changed' })),
        h('td', { text: toText(entry.def) }),
        h('td', {}, valueInput(entry.name, typeof entry.def, value, (v) => set(entry.key, v, !overridden), `override:${entry.key}`)),
        h('td', {}, overridden && h('button', { class: 'btn btn-sm ghost-secondary', type: 'button', text: 'Reset',
          'aria-label': `Reset ${entry.name} to its default`, onclick: () => drop(entry.key) })));
    });
    const reset = () => { for (const entry of entries) delete config[entry.key]; changed(); draw(); };
    // As in the official editor, a copy pastes only into a gamemode with as many values.
    const copy = () => {
      const values = entries.filter((entry) => Object.hasOwn(config, entry.key)).map((entry) => [entry.name, config[entry.key]]);
      copied = { size: entries.length, values };
      draw();
    };
    const paste = () => { for (const [name, value] of copied.values) config[`${GAMEMODE(mode)}.${name}`] = value; changed(); draw(); };
    const pasteOk = copied?.size === entries.length;
    const count = changedIn(mode);
    const search = h('input', { class: 'input config-search', type: 'search', placeholder: 'Search parameters',
      'aria-label': `Search ${mode} parameters`, 'data-focus': 'param-search', value: paramQuery,
      oninput: (event) => { paramQuery = event.target.value; draw(); } });
    return h('div', { class: 'card config-gamemode' },
      h('div', { class: 'config-gamemode-head' },
        h('div', {}, h('div', { class: 'h4 config-accent', text: mode }),
          h('div', { class: 'config-small', text: `${entries.length} parameters · ${count} changed` })),
        h('div', { class: 'config-buttons' },
          count > 0 && h('button', { class: 'btn ghost-secondary', type: 'button', text: 'Reset this gamemode', onclick: reset }),
          h('button', { class: 'btn ghost-primary', type: 'button', text: 'Copy Config', onclick: copy }),
          copied && h('button', {
            class: `btn ${pasteOk ? 'filled-success' : 'filled-surface'}`, type: 'button', text: pasteOk ? 'Paste Config' : 'Invalid Target',
            disabled: !pasteOk, onclick: paste,
          }))),
      h('div', { class: 'config-row' }, search,
        switchInput('Only changed', onlyChanged, (on) => { onlyChanged = on; draw(); }, 'only-changed')),
      shown.length
        ? h('div', { class: 'config-table' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ['Parameter', 'Default', 'Value', ''].map((label) => h('th', { text: label })))),
          h('tbody', {}, rows)))
        : note(onlyChanged ? 'Nothing changed in this gamemode yet.' : 'No parameter matches.'));
  }

  function overrides() {
    const all = overrideKeys();
    // Exact match, as the parameter table looks keys up exactly: an override in other casing is listed here.
    const known = new Set(Object.values(gamemodes).flat().map((entry) => entry.key));
    const stray = all.filter((key) => !known.has(key));
    const resetAll = () => confirmDialog('Reset all gamemode overrides',
      `This removes ${all.length === 1 ? 'the one gamemode override' : `all ${all.length} gamemode overrides`} from this config, `
        + 'so every gamemode goes back to its defaults. '
        + 'Nothing is sent until you press Save.',
      async () => { for (const key of all) delete config[key]; changed(); draw(); }, { label: 'Reset all' });
    const query = modeQuery.trim().toLowerCase();
    const modes = Object.keys(gamemodes).sort().filter((mode) => !query || mode.toLowerCase().includes(query));
    if (picked && !gamemodes[picked]) picked = '';
    return section('gamemode-overrides', 'plus', 'Gamemode Configuration Overrides',
      h('div', { class: 'config-gamemode-bar' },
        note(all.length ? `Change gamemode parameters. ${all.length} override${all.length === 1 ? '' : 's'} set.` : 'Change gamemode parameters.'),
        all.length > 0 && h('button', { class: 'btn ghost-error', type: 'button', text: 'Reset all gamemode overrides', onclick: resetAll })),
      Object.keys(gamemodes).length
        ? [h('input', { class: 'input config-search', type: 'search', placeholder: 'Search gamemodes', 'aria-label': 'Search gamemodes',
            'data-focus': 'mode-search', value: modeQuery, oninput: (event) => { modeQuery = event.target.value; draw(); } }),
          h('div', { class: 'config-mode-grid', role: 'list' }, modes.map((mode) => {
            const count = changedIn(mode);
            return h('button', { type: 'button', role: 'listitem', class: `config-mode-card${picked === mode ? ' picked' : ''}`,
              'aria-pressed': String(picked === mode), 'data-focus': `mode:${mode}`,
              onclick: () => { picked = picked === mode ? '' : mode; paramQuery = ''; draw(); } },
            h('span', { class: 'config-mode-name', text: mode }),
            h('span', { class: 'config-small', text: `${gamemodes[mode].length} parameters` }),
            count > 0 && h('span', { class: 'chip ok config-pill', text: `${count} changed` }));
          })),
          !modes.length && note('No gamemode matches.'),
          gamemodes[picked] && gamemodeTable(picked)]
        : note('No gamemodes were found: they come from the latest netvars server event, and there is none to read here.'),
      // Overrides for gamemodes the server has not reported, so they can still be seen and removed.
      stray.length > 0 && h('div', { class: 'config-stack' },
        h('div', { class: 'h4', text: 'Other overrides' }),
        note('Overrides for gamemodes not in the latest netvars event.'),
        ...stray.map((key) => h('div', { class: 'config-row' }, h('code', { text: key }), h('span', { text: toText(config[key]) }),
          h('span', { class: 'grow' }), removeButton(key, () => drop(key))))));
  }

  function netvarSection() {
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search...', list: 'config-netvars', 'aria-label': 'Add NetVar' });
    search.addEventListener('change', () => {
      if (Object.hasOwn(vars, search.value) && !Object.hasOwn(config, search.value)) set(search.value, vars[search.value], true);
    });
    const rows = Object.entries(vars).filter(([key]) => Object.hasOwn(config, key)).map(([key, def]) =>
      h('div', { class: 'config-row' }, removeButton(pretty(key), () => drop(key)), h('span', { text: pretty(key) }),
        valueInput(pretty(key), typeof def, config[key], (v) => set(key, v))));
    return section('netvars', 'plus', 'Config NetVars',
      h('p', { text: 'Note: These affect all stations in this fleet. If you want to affect only one station, change the station config instead.' }),
      ...rows,
      h('div', { class: 'config-add' }, h('div', { class: 'h4', text: 'Add NetVar' }), search,
        h('datalist', { id: 'config-netvars' }, Object.keys(vars).map((key) => h('option', { value: key })))),
      !Object.keys(vars).length
        && note('No NetVars to pick from: they come from the latest netvars server event, and there is none to read here.'));
  }

  function customField() {
    const key = h('input', { class: 'input', placeholder: 'Enter Key' });
    const value = h('input', { class: 'input', placeholder: 'Enter Value' });
    const gone = h('input', { class: 'input', placeholder: 'Enter Key' });
    return section('custom', 'plus', 'Custom Field',
      h('p', { text: 'These can be netvars if you match the naming scheme correctly. Check the JSON below to see previously applied values. '
        + 'Custom config values are meant as a temporary solution.' }),
      h('div', { class: 'config-add' }, h('div', { class: 'h4', text: 'Add Field' }),
        h('div', { class: 'config-row config-fields' },
          h('label', { class: 'field' }, 'Key', key), h('label', { class: 'field' }, 'Value', value),
          h('button', { class: 'btn ghost-primary', type: 'button', text: 'Add', onclick: () => key.value && set(key.value, value.value, true) }))),
      h('div', { class: 'config-add' }, h('div', { class: 'h4', text: 'Delete Field' }),
        h('div', { class: 'config-row config-fields' }, h('label', { class: 'field' }, 'Key', gone),
          h('button', { class: 'btn ghost-primary', type: 'button', text: 'Delete', onclick: () => gone.value && drop(gone.value) }))));
  }

  const fullView = () => [
    type === 'fleet' && privacy(), boards(), spaces(), overrides(), netvarSection(), customField(),
    h('div', {}, h('button', { class: 'btn ghost-primary', type: 'button', text: 'Edit Raw JSON', onclick: () => { raw = true; draw(); } })),
    json,
  ].filter(Boolean);

  function rawView() {
    const area = h('textarea', { class: 'input config-raw', 'aria-label': 'Raw config JSON', spellcheck: 'false' });
    area.value = JSON.stringify(config, null, 2);
    const valid = h('input', { type: 'checkbox', role: 'switch', disabled: true });
    const parse = () => {
      try {
        const v = JSON.parse(area.value);
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null; // only a key map can be a config
      } catch { return null; }
    };
    const check = () => { rawValid = valid.checked = !!parse(); };
    check();
    area.addEventListener('input', check);
    area.addEventListener('change', () => { const v = parse(); if (v) { config = flatten(v); changed(); } });
    return [
      h('div', {}, h('button', { class: 'btn ghost-primary', type: 'button', text: 'Back to full editor',
        onclick: () => { raw = false; rawValid = true; draw(); } })),
      h('label', { class: 'toggle' }, valid, 'Is Valid JSON'),
      area,
    ];
  }

  async function reload() {
    body.replaceChildren(loadingBar('Loading config'));
    body.inert = false;
    saveButton.disabled = true;
    try {
      const [data, events] = await Promise.all([load(), netvars ? netvars().catch(() => null) : null]);
      if (!fresh()) return;
      original = parseConfig(data && typeof data === 'object' ? data : {});
      config = structuredClone(original);
      vars = netvarList(events?.config);
      gamemodes = gamemodeList(events?.loadedGamemodes ?? events?.loadedgamemodes);
      saveButton.disabled = false;
      changed();
      draw();
    } catch (err) {
      if (fresh()) body.replaceChildren(failure(err));
    }
  }

  async function submit() {
    // The last valid draft is not what the box shows, so it must not be sent.
    if (raw && !rawValid) return status.replaceChildren(failure('The raw JSON is not valid. Fix it before saving.'));
    const diff = configDiff(original, config);
    const setting = Object.keys(diff.set).length;
    if (!setting && !diff.remove.length) return status.replaceChildren(h('p', { class: 'status', text: 'No changes to save.' }));
    saveButton.disabled = true;
    body.inert = true; // edits made now would be lost by the reload after saving
    status.replaceChildren(h('p', { class: 'status', text: 'Saving…' }));
    try {
      // One write at a time, moving the baseline after each, so a retry after a half-done save
      // sends what the server still lacks instead of what it already has.
      if (setting) {
        await save(diff.set);
        for (const key of Object.keys(diff.set)) original[key] = structuredClone(config[key]);
      }
      if (diff.remove.length) {
        await remove(diff.remove);
        for (const key of diff.remove) delete original[key];
      }
      if (!fresh()) return;
      status.replaceChildren(h('p', { class: 'status', text: 'Saved.' }));
      await reload();
      if (fresh()) onsaved?.();
    } catch (err) {
      // Edits are kept; both writes are safe to repeat.
      if (fresh()) { status.replaceChildren(failure(err)); saveButton.disabled = false; body.inert = false; }
    }
  }

  reload();
  return node;
}
