// Fleet Setup: copy one fleet's setup to another, and edit a fleet's branding. Every request
// names its own fleet (source reads, target writes) and the key chosen when the view loaded.
// Writes are classic's: fleet.config.set gets changed keys as strings, fleet.config.delete an
// array of names; roles.create then roles.updatePermissions as classic's role dialog; the name
// goes through fleet.update as classic's admin settings page, the rest of the branding is fleet
// config as classic's "Privacy and Colors" section. Role memberships are never copied.
import { $, api, card, confirmBox, credentialId, failure, field, h, list, loadKeys, loading, manageKeys, message, openSettings, openableFleets, prefs, toast, useKey, watchKeys }
  from './core.js';
import { configStrings } from './config.js';
import { brandingEdits, configRows, editsFor, isColor, rolePlan, shown, validName } from './logic.js';

const TABS = ['config', 'roles', 'branding'];
const state = { fleets: [], source: null, target: null, tab: TABS.includes(prefs.get('tab')) ? prefs.get('tab') : 'config', busy: false, ticket: 0 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const short = (value) => (value == null ? '–' : value.length > 80 ? `${value.slice(0, 80)}…` : value);
const fleetName = (id) => state.fleets.find((fleet) => fleet.fleet_id === id)?.fleet_name ?? id;
const button = (text, onclick, kind) => h('button', { type: 'button', class: kind, text, onclick });
const outcome = (err) => (err?.refused ? ['refused', 'This key is not allowed to do this.'] : ['error', message(err)]);
const head = (...names) => h('thead', {}, h('tr', {}, names.map((name) => h('th', { text: name }))));
const pills = (permissions) => h('span', { class: 'perms' }, permissions.length ? permissions.map((p) => h('span', { class: 'pill', text: p })) : h('span', { class: 'note', text: 'none' }));

// A read names the fleet it was for, so a failure says which one.
const read = (endpointId, fleetId, key) => api(endpointId, { fleetId }, undefined, key).catch((err) => { err.fleet = fleetName(fleetId); throw err; });
const retry = (err) => card(null, err?.fleet ? h('p', { text: `Reading ${err.fleet}:` }) : null, failure(err), h('div', { class: 'row' }, button('Retry', () => draw())));

function setBusy(on) {
  state.busy = on;
  for (const id of ['source', 'target', 'credential', 'reload', ...TABS.map((tab) => `tab-${tab}`)]) $(id).disabled = on;
  for (const set of document.querySelectorAll('fieldset.work')) set.disabled = on;
}
function mark(step, kind, text) {
  step.cell.replaceChildren(h('span', { class: 'result' }, h('span', { class: `pill ${kind}`, text: kind === 'busy' ? 'working' : kind }), text && h('span', { text })));
}

// The dry run: each write as a row, sent one at a time after a confirmation.
function planCard(steps, options) {
  const go = button(options.verb, () => runSteps(steps, options, go), options.danger ? 'danger' : 'primary');
  const body = steps.map((step) => { step.cell = h('td', { text: 'Not sent yet' }); return h('tr', {}, h('td', { text: step.label }), h('td', {}, step.detail), step.cell); });
  return card('Dry run', h('p', { class: 'note', text: `Nothing has been sent. These go to ${fleetName(state.target)}:` }),
    h('table', {}, head('Step', 'Details', 'Result'), h('tbody', {}, body)),
    h('div', { class: 'row' }, go, button('Compare again', () => draw())));
}
async function runSteps(steps, { title, text, verb, danger, stopOnError }, go) {
  if (!(await confirmBox(title, text, verb, !!danger))) return;
  // A key or fleet switch redraws the page; a question left open from before must not send.
  if (!go.isConnected) return toast('The page changed while the question was open. Dry run again.', 'bad');
  setBusy(true);
  go.disabled = true;
  let failed = false;
  let done = 0;
  try {
    for (const step of steps) {
      if (failed && stopOnError) { mark(step, 'skip', 'Not sent: the step before failed'); continue; }
      mark(step, 'busy', 'Sending');
      try { mark(step, 'ok', await step.send()); done += 1; } catch (err) { failed = true; mark(step, ...outcome(err)); }
    }
  } finally { setBusy(false); }
  toast(`${done} of ${plural(steps.length, 'step')} done.`, done === steps.length ? 'ok' : 'bad');
  draw(go.closest('section')); // compare again from what the server now holds, keeping these results
}

// Source and target must be two different fleets this key can open.
function pairProblem() {
  if (state.fleets.length < 2) return 'Copying needs two fleets this key can open. Branding works on one.';
  if (state.source === state.target) return 'Pick two different fleets: copy From one, To another.';
  return null;
}
const checkAll = (rows, on, after) => { for (const row of rows) if (!row.box.disabled) row.box.checked = on; after(); };

// ── Fleet settings ──────────────────────────────────────────────────────────────────────
async function configView(mine, keep) {
  const { source, target } = state;
  const key = credentialId;
  const [from, to] = await Promise.all([read('fleet.config.get', source, key), read('fleet.config.get', target, key)]);
  if (mine !== state.ticket) return;
  const rows = configRows(configStrings(from), configStrings(to));
  const plan = h('div', {}, keep);
  const stale = () => plan.replaceChildren();
  const body = rows.map((row) => {
    row.box = h('input', { type: 'checkbox', 'aria-label': `Copy ${row.key}` });
    row.box.checked = row.kind !== 'remove';
    row.box.addEventListener('change', stale);
    return h('tr', {}, h('td', { class: 'pick' }, row.box), h('td', { text: row.key }), h('td', { text: short(row.from) }), h('td', { text: short(row.to) }),
      h('td', {}, h('span', { class: `pill ${row.kind}`, text: row.kind })));
  });
  const dry = button('Dry run', () => {
    const edits = editsFor(rows.filter((row) => row.box.checked));
    if (!edits.size) return toast('Tick at least one setting.', 'bad');
    const set = Object.fromEntries([...edits].filter(([, value]) => value != null));
    const gone = [...edits].filter(([, value]) => value == null).map(([name]) => name);
    const keys = (names) => h('ul', { class: 'changes' }, names.map((name) => h('li', { text: name })));
    const steps = [];
    if (Object.keys(set).length) {
      steps.push({ label: `Set ${plural(Object.keys(set).length, 'setting')}`, detail: keys(Object.keys(set)),
        send: async () => { await api('fleet.config.set', { fleetId: target }, set, key); return 'Saved'; } });
    }
    if (gone.length) {
      steps.push({ label: `Remove ${plural(gone.length, 'setting')}`, detail: keys(gone),
        send: async () => { await api('fleet.config.delete', { fleetId: target }, gone, key); return 'Removed'; } });
    }
    plan.replaceChildren(planCard(steps, { title: `Copy ${plural(edits.size, 'setting')} to ${fleetName(target)}?`, verb: 'Copy settings', danger: true, stopOnError: true,
      text: `Sets the ticked settings to ${fleetName(source)}'s values and removes the ticked ones it does not have. Station settings are not touched.` }));
  }, 'primary');
  return [
    h('div', { class: 'title' }, h('h1', { text: 'Fleet settings' }), h('span', { class: 'muted', text: `${fleetName(source)} → ${fleetName(target)}` })),
    rows.length ? card(`${plural(rows.length, 'setting')} differ`,
      h('div', { class: 'row' }, button('Tick all', () => checkAll(rows, true, stale)), button('Tick none', () => checkAll(rows, false, stale)),
        h('span', { class: 'note', text: '"remove" rows are settings only the target has; they are left alone unless ticked.' })),
      h('table', {}, head('', 'Setting', fleetName(source), fleetName(target), 'Change'), h('tbody', {}, body)),
      h('div', { class: 'row' }, dry))
      : card(null, h('p', { text: 'The two fleets\' settings already match.' })),
    plan,
  ];
}

// ── Roles ───────────────────────────────────────────────────────────────────────────────
async function rolesView(mine, keep) {
  const { source, target } = state;
  const key = credentialId;
  const [from, to] = await Promise.all([read('roles.list', source, key), read('roles.list', target, key)]);
  if (mine !== state.ticket) return;
  const rows = rolePlan(list(from?.roles), list(to?.roles));
  const plan = h('div', {}, keep);
  const stale = () => plan.replaceChildren();
  const body = rows.map((row) => {
    const fixed = row.kind === 'same' || row.kind === 'ambiguous';
    row.box = h('input', { type: 'checkbox', 'aria-label': `Copy ${row.role.role_name ?? 'role'}`, disabled: fixed });
    row.box.checked = !fixed;
    row.box.addEventListener('change', stale);
    const change = row.kind === 'update' ? [row.add.length ? `+ ${row.add.join(', ')}` : null, row.drop.length ? `− ${row.drop.join(', ')}` : null].filter(Boolean).join('  ') : '';
    return h('tr', {}, h('td', { class: 'pick' }, row.box), h('td', { text: row.role.role_name ?? row.role.role_id }), h('td', {}, pills(row.permissions)),
      h('td', {}, h('span', { class: 'result' }, h('span', { class: `pill ${row.kind}`, text: row.kind === 'same' ? 'already matches' : row.kind }),
        row.kind === 'ambiguous' ? h('span', { text: 'More than one role has this name. Rename one first (Roster or Classic).' }) : change && h('span', { text: change }))));
  });
  const dry = button('Dry run', () => {
    const chosen = rows.filter((row) => row.box.checked);
    if (!chosen.length) return toast('Tick at least one role.', 'bad');
    const steps = chosen.map((row) => {
      const permissions = { permissions: row.permissions };
      if (row.kind === 'create') {
        return { label: `Create "${row.role.role_name}"`, detail: pills(row.permissions), send: async () => {
          const created = await api('roles.create', { fleetId: target }, { role_name: String(row.role.role_name ?? '').trim(), role_description: row.role.role_description ?? '' }, key);
          const roleId = created?.role_id;
          if (!roleId) throw new Error('The role was created but no role_id came back. Compare again before retrying.');
          try { await api('roles.updatePermissions', { fleetId: target, roleId }, permissions, key); } catch (err) {
            err.message = `Created, but its permissions were not set: ${err.message}`;
            throw err;
          }
          return 'Created with its permissions';
        } };
      }
      return { label: `Update "${row.match.role_name}"`, detail: h('span', { text: [row.add.length ? `+ ${row.add.join(', ')}` : '', row.drop.length ? `− ${row.drop.join(', ')}` : ''].filter(Boolean).join('  ') }),
        send: async () => { await api('roles.updatePermissions', { fleetId: target, roleId: row.match.role_id }, permissions, key); return 'Permissions set'; } };
    });
    const admin = chosen.some((row) => row.add.includes('admin') || row.drop.includes('admin'));
    plan.replaceChildren(planCard(steps, { title: `Copy ${plural(chosen.length, 'role')} to ${fleetName(target)}?`, verb: 'Copy roles', danger: admin,
      text: `Creates the missing roles and sets each ticked role's permissions to match ${fleetName(source)}. Members are not copied.${admin ? ' Some of these gain or lose "admin", which means full control of the fleet, up to deleting it.' : ''}` }));
  }, 'primary');
  return [
    h('div', { class: 'title' }, h('h1', { text: 'Roles' }), h('span', { class: 'muted', text: `${fleetName(source)} → ${fleetName(target)}` })),
    h('p', { class: 'note', text: 'Roles match by name (any case). Only names, descriptions of new roles, and permissions are copied: who holds a role is not.' }),
    rows.length ? card(`${plural(rows.length, 'role')} in ${fleetName(source)}`,
      h('div', { class: 'row' }, button('Tick all', () => checkAll(rows, true, stale)), button('Tick none', () => checkAll(rows, false, stale))),
      h('table', {}, head('', 'Role', 'Permissions', `In ${fleetName(target)}`), h('tbody', {}, body)),
      h('div', { class: 'row' }, dry))
      : card(null, h('p', { text: `${fleetName(source)} has no roles.` })),
    plan,
  ];
}

// ── Branding (the target fleet) ─────────────────────────────────────────────────────────
async function brandingView(mine, keep) {
  const { target } = state;
  const key = credentialId;
  const [fleet, raw] = await Promise.all([read('fleet.get', target, key), read('fleet.config.get', target, key)]);
  if (mine !== state.ticket) return;
  const config = configStrings(raw);
  const plan = h('div', {}, keep);
  const name = h('input', { type: 'text', 'aria-label': 'Fleet name', maxlength: 24 });
  name.value = fleet?.fleet_name ?? '';
  const description = h('textarea', { rows: 4, 'aria-label': 'Fleet description', placeholder: 'Enter a message to the fleet.' });
  description.value = shown(config, 'description');
  const logo = h('input', { type: 'url', 'aria-label': 'Logo URL', placeholder: 'https://…' });
  logo.value = shown(config, 'logo');
  const colour = (label, configKey) => {
    const text = h('input', { type: 'text', 'aria-label': `${label} hex`, placeholder: '#rrggbb' });
    text.value = shown(config, configKey);
    const picker = h('input', { type: 'color', 'aria-label': label });
    const sync = () => { picker.value = isColor(text.value) ? text.value : '#000000'; };
    sync();
    text.addEventListener('input', () => { sync(); update(true); });
    picker.addEventListener('input', () => { text.value = picker.value; update(true); });
    return { text, node: field(label, h('span', { class: 'colour' }, picker, text)) };
  };
  const primary = colour('Primary colour', 'primary_color');
  const secondary = colour('Secondary colour', 'secondary_color');
  const toggle = (label, configKey) => {
    const box = h('input', { type: 'checkbox', role: 'switch' });
    box.checked = shown(config, configKey) === 'true';
    box.addEventListener('change', update);
    return { box, node: h('label', { class: 'check' }, box, label) };
  };
  const visible = toggle('Publicly visible', 'is_public');
  const allow = toggle('Allowlist-only fleet', 'is_whitelist');

  const previewName = h('h2', { class: 'name' });
  const previewDesc = h('p', { class: 'desc' });
  const previewMeta = h('p', { class: 'meta' });
  const preview = h('div', { class: 'preview', 'aria-label': 'Preview' }, h('div', { class: 'band' }), h('div', { class: 'inner' }, previewName, previewDesc, previewMeta));
  const nameProblem = h('p', { class: 'error', role: 'alert' });
  function update(edited) {
    if (edited) plan.replaceChildren(); // the first draw keeps the results of a save
    previewName.textContent = name.value || '(no name)';
    previewDesc.textContent = description.value;
    for (const [prop, input] of [['--from', primary.text], ['--to', secondary.text]]) {
      if (isColor(input.value)) preview.style.setProperty(prop, input.value); else preview.style.removeProperty(prop);
    }
    previewMeta.textContent = [visible.box.checked ? 'Public' : 'Unlisted (found by exact station name)', allow.box.checked ? 'allowlist only (fleet:join)' : 'anyone can join',
      logo.value ? `logo ${logo.value}` : 'no logo'].join(' · ');
    nameProblem.textContent = name.value !== (fleet?.fleet_name ?? '') && !validName(name.value) ? 'The name must be longer than 3 and shorter than 25 characters.' : '';
  }
  for (const input of [name, description, logo]) input.addEventListener('input', update);
  update();

  const dry = button('Dry run', () => {
    const steps = [];
    if (name.value !== (fleet?.fleet_name ?? '')) {
      if (!validName(name.value)) return toast('The name must be longer than 3 and shorter than 25 characters.', 'bad');
      const newName = name.value;
      steps.push({ label: 'Rename', detail: h('span', { text: `${fleet?.fleet_name ?? ''} → ${newName}` }), send: async () => {
        const data = await api('fleet.update', { fleetId: target }, { fleet_name: newName }, key);
        // Classic treats any answer without `success` as a rejected name.
        if (!data?.success) throw new Error('Invalid Name: fleet name must be between 3 and 25 characters.');
        return 'Renamed';
      } });
    }
    const set = brandingEdits(config, { description: description.value, logo: logo.value, primary_color: primary.text.value, secondary_color: secondary.text.value,
      is_public: String(visible.box.checked), is_whitelist: String(allow.box.checked) });
    if (Object.keys(set).length) {
      steps.push({ label: `Set ${plural(Object.keys(set).length, 'setting')}`, detail: h('ul', { class: 'changes' }, Object.entries(set).map(([k, v]) => h('li', { text: `${k}: ${short(v)}` }))),
        send: async () => { await api('fleet.config.set', { fleetId: target }, set, key); return 'Saved'; } });
    }
    if (!steps.length) return toast('Nothing has changed.', 'bad');
    plan.replaceChildren(planCard(steps, { title: `Save branding of ${fleetName(target)}?`, verb: 'Save', text: 'Players see the new name, colours and description in the game and on the dashboard.' }));
  }, 'primary');

  return [
    h('div', { class: 'title' }, h('h1', { text: 'Branding' }), h('span', { class: 'muted', text: `${fleetName(target)} (the To fleet)` })),
    h('div', { class: 'grid2' },
      card('Fleet', field('Name', name), nameProblem, field('Description', description), field('Logo URL', logo),
        h('div', { class: 'grid2' }, primary.node, secondary.node),
        h('div', { class: 'switches' }, visible.node, allow.node),
        allow.box.checked ? h('p', { class: 'note', text: 'Allowlisted players are the ones with the fleet:join permission (roles).' }) : null,
        h('div', { class: 'row' }, dry)),
      card('Preview', preview, h('p', { class: 'note', text: 'Colours as the dashboard draws the fleet name. The logo is not loaded here.' }))),
    plan,
  ];
}

// ── Shell ───────────────────────────────────────────────────────────────────────────────
const VIEWS = { config: configView, roles: rolesView, branding: brandingView };
function draw(keep = null) {
  if (state.busy) return;
  const mine = ++state.ticket;
  for (const tab of TABS) $(`tab-${tab}`).setAttribute('aria-pressed', String(state.tab === tab));
  const problem = state.tab !== 'branding' && pairProblem();
  if (problem) return $('case').replaceChildren(card(null, h('p', { text: problem })));
  $('case').replaceChildren(loading('Loading'));
  VIEWS[state.tab](mine, keep).then((nodes) => {
    if (nodes && mine === state.ticket) $('case').replaceChildren(h('fieldset', { class: 'work' }, nodes));
  }, (err) => { if (mine === state.ticket) $('case').replaceChildren(retry(err)); });
}

function fillPicker(select, wanted, avoid) {
  select.replaceChildren(...state.fleets.map((fleet) => h('option', { value: fleet.fleet_id, text: fleet.fleet_name ?? fleet.fleet_id })));
  const ids = state.fleets.map((fleet) => fleet.fleet_id);
  select.value = ids.includes(wanted) ? wanted : ids.find((id) => id !== avoid) ?? ids[0] ?? '';
  return select.value;
}

async function start() {
  state.ticket += 1;
  $('case').replaceChildren(loading('Loading fleets'));
  const keys = await loadKeys();
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = credentialId ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Add an API key to start.' }),
      button('Add an API key', () => manageKeys().catch(report), 'primary')));
  }
  state.fleets = await openableFleets();
  if (!state.fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  state.source = fillPicker($('source'), prefs.get('source'), null);
  state.target = fillPicker($('target'), prefs.get('target'), state.source);
  draw();
}
const report = (err) => toast(message(err), 'bad');
const begin = () => start().catch((err) => $('case').replaceChildren(card(null, failure(err), h('div', { class: 'row' }, button('Retry', begin)))));

for (const tab of TABS) $(`tab-${tab}`).addEventListener('click', () => { if (state.busy) return; state.tab = tab; prefs.set('tab', tab); draw(); });
for (const side of ['source', 'target']) {
  $(side).addEventListener('change', () => { state[side] = $(side).value; prefs.set(side, state[side]); draw(); });
}
$('reload').addEventListener('click', () => draw());
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); begin(); });
watchKeys(() => { if (!state.busy) begin(); });
begin();
