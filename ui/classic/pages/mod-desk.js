// "/fleets/:id/mod-desk": the Moderator preset's landing page (presets.js). Not on the official
// site. Latest reports, active bans and a player lookup on one screen, built from the
// moderation and player pages' own pieces. A panel whose read the key is refused goes away.
import { ago, api, canRead, failure, h, icon, list, loadingBar, parseTime, refreshButton, rerender, show } from '../lib.js';
import { active, button, cell, table } from './moderation-common.js';
import { banDetailsDialog, reportDetailsDialog } from './moderation-dialogs.js';
import { banDialog } from './ban-dialog.js';
import { playerLink } from './player-ui.js';

const SHOWN = 8; // rows per panel; the full pages are one click away
const DAY_MS = 86_400_000;

function panel(title, more, ...children) {
  return h('section', { class: 'card desk-panel' },
    h('header', { class: 'toolbar' }, h('h2', { class: 'h3', text: title }), more), ...children);
}

// Runs `load` into `body` once the key is known to be allowed; removes `node` if refused.
async function fill(node, body, allowed, load, fresh) {
  if (!(await allowed)) { if (fresh()) node.remove(); return; }
  try {
    const content = await load();
    if (fresh()) body.replaceChildren(...[content].flat());
  } catch (err) { if (fresh()) body.replaceChildren(failure(err)); }
}

export default async function modDesk({ fleetId, fleet, base, fresh }) {
  const reportsBody = h('div', {}, loadingBar('Loading reports'));
  const reports = panel('Latest reports',
    h('a', { class: 'anchor', href: `${base}/moderation/reports`, text: 'All reports' }), reportsBody);

  const bansBody = h('div', {}, loadingBar('Loading bans'));
  const bans = panel('Active bans', h('span', { class: 'toolbar' },
    h('button', { class: 'btn btn-sm ghost-secondary', type: 'button', onclick: () => banDialog({ fleetId, onDone: rerender }) },
      'Ban Player', icon('gavel')),
    h('a', { class: 'anchor', href: `${base}/moderation/bans`, text: 'All bans' })), bansBody);

  // Same search the Players page runs, kept to a few results.
  const results = h('div', { class: 'desk-results' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search for a user...', 'aria-label': 'Search for a user' });
  let ticket = 0;
  const lookup = h('form', { class: 'people-search', onsubmit: async (event) => {
    event.preventDefault();
    const current = ++ticket;
    const query = search.value.trim();
    if (!query) return results.replaceChildren();
    results.replaceChildren(loadingBar('Searching players'));
    try {
      const data = await api('player.listByFleet', { fleetId, page_size: SHOWN, page: 1, search_string: query });
      if (!fresh() || current !== ticket) return;
      const rows = list(data?.items);
      results.replaceChildren(...(rows.length ? rows.map((player) => playerLink(base, player)) : [h('p', { text: 'No players found.' })]));
    } catch (err) { if (fresh() && current === ticket) results.replaceChildren(failure(err)); }
  } }, search, h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Search' }));
  const players = panel('Find a player', null, lookup, results);

  show(h('header', { class: 'toolbar' },
    h('h1', { class: 'h1' }, 'Mod desk: ', h('span', { class: 'gradient', text: fleet.fleet_name ?? fleetId })),
    refreshButton()),
  h('div', { class: 'desk-grid' }, reports, bans, players));

  await Promise.all([
    fill(reports, reportsBody, canRead('reports.list', { fleetId, limit: 1 }), async () => {
      const rows = list((await api('reports.list', { fleetId, limit: 1000 }))?.items)
        .sort((a, b) => (parseTime(b.created) || 0) - (parseTime(a.created) || 0));
      const today = rows.filter((row) => Date.now() - parseTime(row.created) < DAY_MS).length;
      return [h('p', { class: 'status', text: `${today.toLocaleString()} in the last 24 hours, ${rows.length.toLocaleString()} loaded.` }),
        table(['Reported', 'Reason', 'When'], h('tbody', {}, rows.length ? rows.slice(0, SHOWN).map((report) => {
          const open = () => reportDetailsDialog({ fleetId, report });
          return h('tr', { onclick: (event) => { if (!event.target.closest('button')) open(); } },
            h('td', {}, button(report.reported_username ?? report.reported_player_id, open, 'mod-name')),
            cell(report.reason), cell(ago(report.created)));
        }) : h('tr', {}, h('td', { colspan: 3, text: 'No reports found.' }))))];
    }, fresh),
    fill(bans, bansBody, canRead('moderation.bans', { fleetId }), async () => {
      // Soonest to expire first; permanent bans last.
      const rows = list((await api('moderation.bans', { fleetId, include_revoked: true, include_expired: true }))?.bans)
        .filter(active).sort((a, b) => (parseTime(a.expiration) || Infinity) - (parseTime(b.expiration) || Infinity));
      return [h('p', { class: 'status', text: `${rows.length.toLocaleString()} active.` }),
        table(['Name', 'Reason', 'Expires'], h('tbody', {}, rows.length ? rows.slice(0, SHOWN).map((ban) => {
          const open = () => banDetailsDialog({ fleetId, banId: ban.ban_id });
          return h('tr', { onclick: (event) => { if (!event.target.closest('button')) open(); } },
            h('td', {}, button(ban.username ?? ban.user_id, open, 'mod-name')),
            cell(ban.reason), cell(ban.expiration ? ago(ban.expiration) : 'Permanent'));
        }) : h('tr', {}, h('td', { colspan: 3, text: 'No active bans.' }))))];
    }, fresh),
    // The lookup shows straight away and goes once the players read answers 401.
    canRead('player.listByFleet', { fleetId, page_size: 1 }).then((ok) => { if (!ok && fresh()) players.remove(); }),
  ]);
}
