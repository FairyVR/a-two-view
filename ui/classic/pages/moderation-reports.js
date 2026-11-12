import { ago, api, failure, h, list, loadingBar, show } from '../lib.js';
import { button, cell, table } from './moderation-common.js';
import { reportDetailsDialog } from './moderation-dialogs.js';

export default async function reports({ fleetId, fresh }) {
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Filter reports...', 'aria-label': 'Filter reports' });
  const output = h('div', {}, loadingBar('Loading reports'));
  let rows = [];
  const draw = () => {
    if (!fresh()) return;
    const query = search.value.toLocaleLowerCase();
    const filtered = rows.filter(row => [row.reported_username, row.reporting_username]
      .some(name => String(name ?? '').toLocaleLowerCase().includes(query)));
    output.replaceChildren(table(['Reported Player', 'Reported By', 'Reason', 'Comments', 'Created At', 'Last Updated'],
      h('tbody', {}, filtered.length ? filtered.map(report => {
        const open = () => reportDetailsDialog({ fleetId, report });
        return h('tr', { onclick: event => { if (!event.target.closest('button')) open(); } },
          h('td', {}, button(report.reported_username ?? report.reported_player_id, open, 'mod-name')),
          cell(report.reporting_username), cell(report.reason), cell(report.comments), cell(ago(report.created)),
          cell(report.updated === report.created ? '--' : ago(report.updated)));
      }) : h('tr', {}, h('td', { colspan: 6, text: 'No reports found.' })))));
  };
  search.addEventListener('input', draw);
  show(h('div', { class: 'mod-search' }, search),
    h('p', { class: 'mod-center status',
      text: "Showing the last 1000 reports for this fleet. To view older reports, go to a specific player's page." }),
    h('p', { class: 'mod-center status',
      text: 'Note: Previously the reporter/reported columns were flipped. These are now correct.' }), output);
  try {
    const data = await api('reports.list', { fleetId, limit: 1000 });
    if (!fresh()) return;
    rows = list(data?.items); draw();
  } catch (err) { if (fresh()) output.replaceChildren(failure(err)); }
}
