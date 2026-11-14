// Roster: a fleet's roles and who holds them. Writes are the requests classic makes (which
// mirror the official dashboard); the server decides what this key may change.
import { $, act, ago, api, card, confirmBox, credentialId, failure, field, fillFleets, h, list, loadKeys, loading, manageKeys, message, openSettings, prefs, toast, useKey, watchKeys }
  from './core.js';

// The official role editor's scopes, plus the Level Editor ones the owner asked for.
const PERMISSIONS = `admin station:create station:delete station:write station:read
station_config:write station_config:read station:key:create global:key:create global:key:delete
role:read role:write global:fleet:create global:fleet:delete fleet:read fleet:join fleet:write
fleet_config:read fleet_config:write config_netvars:write custom_config:write record_entry:write
self:key:create server_login server_event:read server_event:write user:create user:delete global:user_data
user_data:read user_login user_permissions:read user_roles:read user_roles:write user_ban:write
user_ban_short:write user_ban:update user_ban:revoke user_mute user_kick user_warn global_voip dev_inputs
key_holder key_holder_circuitlounge key_holder_driftplex key_holder_complex key_holder_office
color:red color:yellow color:green anonymous_mode fleet_report:read fleet_report:write
self:fleet_report:read self:fleet_report:write
global:level_editor level_editor`.split(/\s+/);
function permissionGroup(scope) {
  if (scope === 'admin') return 'Full control';
  if (scope === 'global:level_editor' || scope === 'level_editor') return 'Level Editor';
  if (/^(global:|self:)/.test(scope)) return 'Global';
  if (scope.startsWith('fleet_report:')) return 'Reports';
  if (scope.startsWith('fleet:')) return 'Fleet';
  if (scope.startsWith('station:')) return 'Stations';
  if (/config|record_entry/.test(scope)) return 'Config';
  if (/^user_(ban|mute|kick|warn)/.test(scope)) return 'Moderation';
  if (scope.startsWith('server_event:')) return 'Server events';
  if (/^(role:|user:|user_data:|user_permissions:|user_roles:)/.test(scope)) return 'Roles and players';
  return PERMISSIONS.includes(scope) ? 'In-game' : 'Other';
}

// Every view captures the fleet id and key it was drawn for and calls the API with those only;
// `ticket` changes whenever the view, fleet or key changes, and older answers are dropped.
// `lookup` and `starts` do the same for a player's roles and for start-up.
const state = { fleetId: null, roles: [], selected: null, ticket: 0, rolesLoad: 0, lookup: 0, starts: 0 };
// Classic's role-bulk-parse.js: split on newlines, commas, semicolons, tabs; drop repeats
// ignoring case, keeping the first spelling.
function parseNames(text) {
  const seen = new Set();
  return String(text).split(/[\n\r,;\t]/).map((name) => name.trim()).filter((name) => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// Typed "confirm" for changes to a role holding admin, as classic does (player-ui.js).
const adminWord = (role) => (list(role.permissions).includes('admin') ? 'confirm' : null);

// Add one player to a role, by name when there is one (as classic does).
async function assign(fleetId, player, roleId, key) {
  if (!player.username) return api('roles.assignById', { fleetId, userId: player.user_id, roleId }, undefined, key);
  const result = await api('roles.assign', { fleetId }, { username: player.username, role_id: roleId, expires_hours: 0 }, key);
  if (result?.user_exists === false) throw new Error(`No player named ${player.username}.`);
  if (result?.success !== true) throw new Error(`The server did not confirm adding ${player.username}.`);
  return result;
}

// ── Role list ───────────────────────────────────────────────────────────────────────────
function drawQueue() {
  const q = $('filter').value.trim().toLowerCase();
  const roles = state.roles.filter((role) => !q || String(role.role_name ?? '').toLowerCase().includes(q));
  $('queue').replaceChildren(...(roles.length ? roles.map((role) => h('li', {}, h('button', {
    type: 'button', 'aria-current': String(role.role_id === state.selected?.role_id), onclick: () => selectRole(role),
  }, h('strong', { text: role.role_name ?? role.role_id }),
  h('small', { text: `${list(role.permissions).length} permissions · ${role.role_description ?? ''}` }))))
    : [h('li', { class: 'muted', text: 'No roles.' })]));
}
async function loadRoles(keep) {
  const mine = ++state.rolesLoad;
  $('queue').replaceChildren(h('li', {}, loading('Loading roles')));
  try {
    const data = await api('roles.list', { fleetId: state.fleetId }, undefined, credentialId);
    if (mine !== state.rolesLoad) return;
    state.roles = list(data?.roles).sort((a, b) => String(a.role_name ?? '').localeCompare(String(b.role_name ?? '')));
  } catch (err) {
    if (mine !== state.rolesLoad) return;
    state.roles = [];
    $('queue').replaceChildren(h('li', {}, failure(err)));
    return;
  }
  drawQueue();
  const again = keep && state.roles.find((role) => role.role_id === keep);
  if (again) selectRole(again);
  else if (!state.selected) playerCase();
}

// ── A role ──────────────────────────────────────────────────────────────────────────────
function selectRole(role) {
  state.selected = role;
  state.ticket += 1;
  drawQueue();
  $('case').replaceChildren(...roleCase(role));
  $('case').scrollTop = 0;
}

function roleCase(role) {
  const fleetId = state.fleetId;
  const key = credentialId;
  const mine = state.ticket; // this view, fleet and key (selectRole and clearScreen change it)
  const current = () => mine === state.ticket;
  const creating = !role.role_id;
  let roleId = role.role_id; // kept once created, so a failed permissions step is retried, not re-created
  let lostId = false;
  const name = h('input', { class: 'wide', 'aria-label': 'Role name', placeholder: 'Role name' });
  name.value = role.role_name ?? '';
  const description = h('textarea', { 'aria-label': 'Role description', placeholder: 'What this role is for' });
  description.value = role.role_description ?? '';
  const chosen = new Set(list(role.permissions));
  const dirty = h('span', { class: 'dirty' });
  const markDirty = () => { dirty.textContent = 'Unsaved changes'; };
  name.addEventListener('input', markDirty);
  description.addEventListener('input', markDirty);

  // Every known scope, plus any the role has that the list does not know.
  const scopes = [...new Set([...PERMISSIONS, ...chosen])];
  const groups = new Map(); // not Map.groupBy: older macOS webviews lack it
  for (const scope of scopes) groups.set(permissionGroup(scope), [...(groups.get(permissionGroup(scope)) ?? []), scope]);
  const ticks = h('div', { class: 'perm-groups' }, [...groups].map(([group, items]) => h('fieldset', {}, h('legend', { text: group }),
    items.map((scope) => {
      const box = h('input', { type: 'checkbox' });
      box.checked = chosen.has(scope);
      box.addEventListener('change', () => { if (box.checked) chosen.add(scope); else chosen.delete(scope); markDirty(); });
      return h('label', {}, box, h('code', { text: scope }));
    }))));

  const save = h('button', { type: 'button', class: 'primary', text: creating ? 'Create role' : 'Save role' });
  save.addEventListener('click', async () => {
    if (lostId) return toast('The role was created but the server sent no id. Reload to see it.', 'bad');
    if (!name.value.trim()) return toast('Give the role a name.', 'bad');
    if ((adminWord(role) || chosen.has('admin')) && !(await confirmBox('Confirm admin role changes',
      'Admin grants full control. Removing it may prevent fleet management.', 'Save', true, 'confirm'))) return;
    const body = { role_name: name.value.trim(), role_description: description.value };
    const saved = await act(save, async () => {
      if (!roleId) {
        roleId = (await api('roles.create', { fleetId }, body, key))?.role_id;
        if (!roleId) { lostId = true; throw new Error('The role was created but the server sent no id. Reload to see it.'); }
        save.textContent = 'Save role';
      } else await api('roles.update', { fleetId, roleId }, body, key);
      await api('roles.updatePermissions', { fleetId, roleId }, { permissions: [...chosen] }, key);
      return roleId;
    }, creating ? `Role ${body.role_name} created.` : `Role ${body.role_name} saved.`);
    if (typeof saved === 'string' && current()) { dirty.textContent = ''; loadRoles(saved); }
  });
  const remove = creating ? null : h('button', { type: 'button', class: 'danger', text: 'Delete role' });
  remove?.addEventListener('click', async () => {
    if (!(await confirmBox(`Delete ${role.role_name}?`, 'Everyone loses this role and its permissions. This cannot be undone.', 'Delete', true, adminWord(role)))) return;
    if (await act(remove, () => api('roles.delete', { fleetId, roleId: role.role_id }, undefined, key), `Role ${role.role_name} deleted.`) && current()) {
      state.selected = null;
      loadRoles();
    }
  });

  return [
    h('div', { class: 'title' }, h('h1', { text: creating ? 'New role' : role.role_name ?? role.role_id }), dirty),
    card('Role', field('Name', name), field('Description', description)),
    card(`Permissions`, h('p', { class: 'muted', text: '"admin" alone grants every scope in this fleet.' }), ticks),
    h('div', { class: 'row' }, save, h('span', { class: 'grow' }), remove),
    !creating && membersCard(role, fleetId, key),
  ];
}

// The add form is drawn whatever the members read answers: only a write's own 401 says no.
function membersCard(role, fleetId, key) {
  const heading = h('h3', { text: 'Members' });
  const members = h('ul', { class: 'members' }, h('li', {}, loading('Loading members')));
  const mine = state.ticket;
  const names = h('textarea', { 'aria-label': 'Usernames to add', placeholder: 'Usernames to add: one per line, or separated by commas' });
  const add = h('button', { type: 'button', class: 'primary', text: 'Add to role' });
  const results = h('ul', { class: 'members results' });
  add.addEventListener('click', async () => {
    const wanted = parseNames(names.value);
    if (!wanted.length) return toast('Enter at least one username.', 'bad');
    add.disabled = true;
    results.replaceChildren();
    let added = 0;
    for (const username of wanted) {
      try {
        await assign(fleetId, { username }, role.role_id, key);
        added += 1;
        results.append(h('li', { class: 'ok-text', text: `Added ${username}` }));
      } catch (err) { results.append(h('li', { class: 'bad-text', text: `${username}: ${message(err)}` })); }
    }
    add.disabled = false;
    toast(`Added ${added} of ${wanted.length} to ${role.role_name}.`, added === wanted.length ? 'ok' : 'bad');
    if (added) { names.value = ''; draw(); }
  });
  const draw = async () => {
    try {
      const data = await api('roles.members', { fleetId, roleId: role.role_id }, undefined, key);
      if (mine !== state.ticket) return;
      const users = list(data?.users);
      heading.textContent = `Members (${users.length})`;
      members.replaceChildren(...(users.length ? users.map((user) => h('li', {}, h('span', { text: user.username ?? user.user_id }),
        h('small', { class: 'muted', text: `seen ${ago(user.last_login) || 'never'}` }),
        h('button', { type: 'button', text: 'Remove', onclick: async (event) => {
          if (!(await confirmBox(`Remove ${user.username ?? user.user_id}?`, `They lose the ${role.role_name} role.`, 'Remove', true, adminWord(role)))) return;
          if (await act(event.target, () => api('roles.unassign', { fleetId, roleId: role.role_id, userId: user.user_id }, undefined, key),
            `${user.username ?? user.user_id} removed from ${role.role_name}.`)) draw();
        } }))) : [h('li', { class: 'muted', text: 'Nobody has this role.' })]));
    } catch (err) { if (mine === state.ticket) members.replaceChildren(h('li', {}, failure(err))); }
  };
  draw();
  return card(null, heading, members, field('Add players', names), h('div', { class: 'row' }, add), results);
}

// ── One player's roles ──────────────────────────────────────────────────────────────────
function playerCase() {
  state.selected = null;
  state.ticket += 1;
  drawQueue();
  const mine = state.ticket;
  const fleetId = state.fleetId;
  const key = credentialId;
  const search = h('input', { type: 'search', placeholder: 'Search players in this fleet', 'aria-label': 'Search players', class: 'wide' });
  const found = h('ul', { class: 'members' });
  const detail = h('div');
  let searches = 0; // a slower earlier search can't replace a newer one
  const run = async () => {
    const n = ++searches;
    found.replaceChildren(h('li', {}, loading('Searching')));
    try {
      const query = search.value.trim();
      const data = await api('player.listByFleet', { fleetId, page_size: 20, page: 1, ...(query ? { search_string: query } : {}) }, undefined, key);
      if (mine !== state.ticket || n !== searches) return;
      const players = list(data?.items);
      found.replaceChildren(...(players.length ? players.map((player) => h('li', {}, h('span', { text: player.username ?? player.user_id }),
        h('small', { class: 'muted', text: `seen ${ago(player.last_login) || 'never'}` }),
        h('button', { type: 'button', text: 'Roles…', onclick: () => playerRoles(player, detail, mine, fleetId, key) })))
        : [h('li', { class: 'muted', text: 'No players found.' })]));
    } catch (err) { if (mine === state.ticket && n === searches) found.replaceChildren(h('li', {}, failure(err))); }
  };
  $('case').replaceChildren(h('div', { class: 'title' }, h('h1', { text: "Set a player's roles" })),
    card(null, h('form', { onsubmit: (event) => { event.preventDefault(); run(); } }, search), found), detail);
  search.focus();
  run();
}

async function playerRoles(player, host, mine, fleetId, key) {
  const name = player.username ?? player.user_id;
  const look = ++state.lookup; // a slower answer for a player picked earlier is dropped
  const current = () => mine === state.ticket && look === state.lookup;
  host.replaceChildren(card(name, loading('Loading roles')));
  try {
    const held = await api('player.roles', { fleetId, userId: player.user_id }, undefined, key);
    if (!current()) return;
    const has = new Set(list(held?.roles).filter((role) => !role.fleet_id || role.fleet_id === fleetId).map((role) => role.role_id));
    // A tick is applied once confirmed (removals, and anything on an admin role, ask first),
    // and undone on screen if cancelled or refused.
    const ticks = state.roles.map((role) => {
      const box = h('input', { type: 'checkbox' });
      box.checked = has.has(role.role_id);
      box.addEventListener('change', async () => {
        const adding = box.checked;
        const word = adminWord(role);
        if ((!adding || word) && !(await confirmBox(adding ? `Give ${name} ${role.role_name}?` : `Remove ${role.role_name} from ${name}?`,
          word ? 'This role has admin: full control of the fleet.' : `They lose the ${role.role_name} role.`,
          adding ? 'Add' : 'Remove', true, word))) { box.checked = !adding; return; }
        const ok = await act(box, () => (adding ? assign(fleetId, player, role.role_id, key)
          : api('roles.unassign', { fleetId, roleId: role.role_id, userId: player.user_id }, undefined, key)),
        `${name} ${adding ? 'now has' : 'no longer has'} ${role.role_name}.`);
        if (!ok) box.checked = !adding;
      });
      return h('label', {}, box, h('span', { text: role.role_name ?? role.role_id }), h('small', { class: 'muted', text: role.role_description ?? '' }));
    });
    host.replaceChildren(card(`${name}'s roles`, h('p', { class: 'muted', text: 'Ticking applies at once; unticking, or any change to an admin role, asks first.' }),
      h('div', { class: 'role-ticks' }, ticks.length ? ticks : h('p', { class: 'muted', text: 'This fleet has no roles yet.' }))));
  } catch (err) { if (current()) host.replaceChildren(card(name, failure(err))); }
}

// ── Start-up ────────────────────────────────────────────────────────────────────────────
async function start(mine) {
  const keys = await loadKeys();
  if (mine !== state.starts) return;
  const select = $('credential');
  select.replaceChildren(...keys.map((key) => h('option', { value: key.id, text: key.label })));
  select.value = keys.find((key) => key.id === prefs.get('credential'))?.id ?? keys[0]?.id ?? '';
  select.hidden = keys.length < 2;
  if (!keys.length) {
    return $('case').replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Add an API key to start.' }),
      h('button', { type: 'button', class: 'primary', text: 'Add an API key', onclick: () => manageKeys().catch(report) })));
  }
  $('case').replaceChildren(loading('Loading fleets'));
  const pick = h('select'); // filled off screen, so an older start can't replace a newer one's fleets
  const fleets = await fillFleets(pick);
  if (mine !== state.starts) return;
  $('fleet').replaceChildren(...pick.children);
  $('fleet').value = pick.value;
  $('fleet').onchange = pick.onchange;
  if (!fleets.length) return $('case').replaceChildren(h('p', { class: 'empty', text: 'This key cannot open any fleet.' }));
  switchFleet();
}
const report = (err) => toast(message(err), 'bad');
// Drops the editor and lists at once, so nothing on screen can act on the old fleet or key.
function clearScreen() {
  Object.assign(state, { selected: null, roles: [] });
  state.ticket += 1;
  state.rolesLoad += 1;
  state.lookup += 1;
  $('queue').replaceChildren();
  $('case').replaceChildren();
}
function switchFleet() {
  state.fleetId = $('fleet').value;
  clearScreen();
  loadRoles().catch(report);
}
// (Re)starts for the current key. A failure stays on screen with Retry; an older start is dropped.
function begin() {
  const mine = ++state.starts;
  clearScreen();
  start(mine).catch((err) => {
    if (mine === state.starts) $('case').replaceChildren(failure(err), h('button', { type: 'button', text: 'Retry', onclick: begin }));
  });
}

$('fleet').addEventListener('change', switchFleet);
$('filter').addEventListener('input', drawQueue);
$('new-role').addEventListener('click', () => { state.selected = { role_id: null }; state.ticket += 1; drawQueue(); $('case').replaceChildren(...roleCase({})); });
$('find-player').addEventListener('click', playerCase);
$('reload').addEventListener('click', () => loadRoles(state.selected?.role_id).catch(report));
$('settings').addEventListener('click', () => openSettings().catch(report));
$('credential').addEventListener('change', (event) => { useKey(event.target.value); begin(); });
watchKeys(begin);
begin();
