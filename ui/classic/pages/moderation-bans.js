import { ago, api, failure, h, icon, list, loadingBar, parseTime, refreshButton, rerender, show, toggle, prefs } from '../lib.js';
import { banDialog } from './ban-dialog.js';
import { banDetailsDialog } from './moderation-dialogs.js';
import { active, badge, button, cell } from './moderation-common.js';

export default async function bans({ fleetId, fresh }) {
  const heading = h('h1', { class: 'h1 mod-center', text: 'Bans' });
  const description = h('p', { class: 'mod-center',
    text: 'This page shows all the bans that have been given this fleet. You can grant and revoke bans from the table below.' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search for a user...',
    'aria-label': 'Search for a user', list: 'mod-ban-names' });
  const names = h('datalist', { id: 'mod-ban-names' });
  const output = h('div', {}, loadingBar('Loading bans'));
  let rows = [], sort = 'timestamp', direction = -1;
  let onlyActive = prefs.get('moderationActive') === '1';
  const toolbar = h('div', { class: 'toolbar mod-toolbar' },
    toggle('Only Active Bans', 'moderationActive', value => { onlyActive = value; draw(); }),
    h('button', { class: 'btn ghost-secondary', type: 'button', onclick: () => banDialog({ fleetId, onDone: rerender }) },
      'Ban Player', icon('gavel')), refreshButton(rerender));
  function draw() {
    if (!fresh()) return;
    const filtered = rows.filter(ban => (!onlyActive || active(ban)) &&
      String(ban.username ?? '').toLowerCase().includes(search.value.toLowerCase())).sort((a, b) => {
      if (!a[sort]) return b[sort] ? 1 : 0;
      if (!b[sort]) return -1;
      return direction * (parseTime(a[sort]) - parseTime(b[sort]));
    });
    const sortHeading = (key, label) => h('th', { 'aria-sort': sort === key ?
      direction === 1 ? 'ascending' : 'descending' : 'none' }, button(`${label}${sort === key ? direction === 1 ? ' ↑' : ' ↓' : ''}`,
    () => { direction = sort === key ? -direction : -1; sort = key; draw(); }, 'mod-sort'));
    output.replaceChildren(h('div', { class: 'mod-table' }, h('table', { class: 'table interactive' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Name' }), h('th', { text: 'Reason' }),
        sortHeading('timestamp', 'Timestamp'), sortHeading('expiration', 'Expiration'), h('th', { text: 'Status' }))),
      h('tbody', {}, filtered.length ? filtered.map(ban => {
        const open = () => banDetailsDialog({ fleetId, banId: ban.ban_id });
        return h('tr', { onclick: event => { if (!event.target.closest('button')) open(); } },
          h('td', {}, button(ban.username ?? ban.user_id, open, 'mod-name')), cell(ban.reason), cell(ago(ban.timestamp)),
          cell(ban.expiration ? ago(ban.expiration) : 'Permanent'), h('td', {}, badge(ban)));
      }) : h('tr', {}, h('td', { colspan: 5, text: 'No bans found.' }))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 5, text:
        `${filtered.length !== rows.length ? `Filtered ${filtered.length}   ` : ''}Total ${rows.length}` }))))));
  }
  search.addEventListener('input', draw);
  show(heading, description, h('div', { class: 'mod-search' }, search, names), toolbar,
    h('h2', { class: 'h3', text: 'Fleet Bans' }), output);
  try {
    const data = await api('moderation.bans', { fleetId, include_revoked: true, include_expired: true });
    if (!fresh()) return;
    rows = list(data?.bans);
    names.replaceChildren(...[...new Set(rows.map(ban => ban.username).filter(Boolean))].map(value => h('option', { value })));
    draw();
  } catch (err) { if (fresh()) output.replaceChildren(failure(err)); }
}
