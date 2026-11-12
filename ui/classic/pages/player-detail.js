import { ago, api, failure, h, list, loadingBar, parseTime, rerender, show } from '../lib.js';
import { banDialog } from './ban-dialog.js';
import { chooseRoles } from './player-roles.js';
import { button, cell, chips, heading, table } from './player-ui.js';

export default async function detail(context) {
  const { fleetId, rest, fresh } = context;
  if (rest.length !== 1) return show(failure('There is no such player page.'));
  const params = { fleetId, userId: rest[0] };
  const profile = h('div', {}, loadingBar('Loading player data'));
  const roles = h('section');
  const bans = h('section');
  const against = h('section');
  const by = h('section');
  show(h('div', { class: 'people-detail' }, profile, roles, bans, against, by));
  let player;
  async function loadProfile() {
    try {
      player = await api('player.get', params);
      if (!fresh()) return;
      if (!player) { profile.replaceChildren(h('p', { text: 'Player not found.' })); return; }
      profile.replaceChildren(heading(player.username), h('table', { class: 'table' }, h('tbody', {},
        ...[['Player ID:', player.user_id], ['Created:', ago(player.created)], ['Last Seen:', ago(player.last_login)]]
          .map(([label, value]) => h('tr', {}, h('th', { scope: 'row', text: label }), cell(value))))),
      button('Modify User', () => chooseRoles(context, player, true)));
    } catch (err) {
      if (fresh()) profile.replaceChildren(failure(err));
    }
  }
  async function loadSection(node, endpoint, draw, extra = {}) {
    node.replaceChildren(loadingBar(`Loading ${endpoint}`));
    try {
      const data = await api(endpoint, { ...params, ...extra });
      if (!fresh()) return;
      node.replaceChildren(...draw(data));
    } catch (err) {
      if (fresh()) node.replaceChildren(failure(err));
    }
  }
  await loadProfile();
  if (!fresh()) return;
  await Promise.all([
    loadSection(roles, 'player.roles', (data) => [
      h('div', { class: 'toolbar' }, h('h2', { class: 'h3', text: 'Roles:' }),
        player && button('Change Roles', () => chooseRoles(context, player))),
      table(['Role Name', 'Permissions'], list(data?.roles).filter((r) => r.fleet_id === fleetId).map((r) =>
        h('tr', {}, h('td', {}, h('strong', { text: r.role_name }), h('small', { text: r.role_description ?? '' })),
          h('td', {}, chips(r.permissions))))),
    ]),
    loadSection(bans, 'player.bans', (data) => {
      const rows = list(data?.items);
      const active = rows.filter((ban) => !ban.revoked && (!ban.expiration || parseTime(ban.expiration) > Date.now()));
      return [h('div', { class: 'toolbar' }, h('h2', { class: 'h3', text: 'Ban Information:' }),
        player && button('Add Ban +', () => banDialog({ fleetId, username: player.username,
          onDone: () => { if (fresh()) rerender(); } }))),
      h('p', { class: active.length ? 'status bad' : 'status people-online',
        text: active.length ? (active[0].expiration ? `Banned Until ${ago(active[0].expiration)}` : 'Permanently Banned') : 'Not Banned' }),
      table(['Created By', 'Reason', 'Created', 'Expires', 'Status'], rows.map((ban) => {
        const state = ban.revoked ? 'Revoked' : !ban.expiration || parseTime(ban.expiration) > Date.now() ? 'Active' : 'Expired';
        const kind = { Revoked: 'gold', Active: 'ok', Expired: 'bad' }[state];
        return h('tr', {}, cell(ban.created_by), cell(ban.reason), cell(ago(ban.timestamp)),
          cell(ban.expiration ? ago(ban.expiration) : 'Permanent'), h('td', {}, h('span', { class: `chip ${kind}`, text: state })));
      }))];
    }, { include_expired: true, include_revoked: true }),
    ...[[against, 'reports.againstUser', 'Against', 'Reported By', 'reporting'],
      [by, 'reports.byUser', 'By', 'Reported Player', 'reported']].map(([node, endpoint, direction, label, prefix]) =>
      loadSection(node, endpoint, (data) => {
        const rows = list(data?.items);
        const unique = new Set(rows.map((r) => r[`${prefix}_player_id`])).size;
        return [h('h2', { class: 'h3',
          text: `Reports ${direction} this Player (${rows.length === 500 ? '500+' : rows.length}, ${unique} unique):` }),
        table([label, 'Reason', 'Comments', 'Created At', 'Last Updated'], rows.map((r) => h('tr', {},
          cell(r[`${prefix}_username`]), cell(r.reason), cell(r.comments), cell(ago(r.created)),
          cell(r.updated === r.created ? '--' : ago(r.updated)))))];
      }, { limit: 500 })),
  ]);
  if (!fresh()) return;
}
