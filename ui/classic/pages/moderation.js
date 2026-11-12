import { api, canRead, failure, h, icon, list, loadingBar, show, subtabs, tab } from '../lib.js';
import bans from './moderation-bans.js';
import reports from './moderation-reports.js';
import { active } from './moderation-common.js';

export default async function moderation(context) {
  const { fleetId, fleet, base, rest, fresh } = context;
  const section = rest[0];
  // Bans and Reports each need their own read; a tab the key is refused is hidden.
  const drawTabs = (bansOk, reportsOk) => subtabs(h('span', { class: 'tab eyebrow', text: 'Moderation' }),
    (bansOk || section === 'bans') && tab(`${base}/moderation/bans`, section === 'bans', icon('gavel'), 'Bans'),
    (reportsOk || section === 'reports') && tab(`${base}/moderation/reports`, section === 'reports', icon('account-alert'), 'Reports'));
  drawTabs(false, false); // tabs appear once their reads have answered, so none flashes up
  const reads = Promise.all([canRead('moderation.bans', { fleetId }), canRead('reports.list', { fleetId, limit: 1 })]);
  reads.then(([bansOk, reportsOk]) => { if (fresh()) drawTabs(bansOk, reportsOk); });
  if (rest.length > 1) return show(failure('There is no such moderation page.'));
  if (section === 'bans') return bans(context);
  if (section === 'reports') return reports(context);
  if (section) return show(failure('There is no such moderation page.'));
  const reportCount = h('div', {}, loadingBar('Loading reports'));
  const banCount = h('div', {}, loadingBar('Loading bans'));
  show(h('div', { class: 'mod-summary' }, h('h2', { class: 'h2' }, 'On ',
    h('span', { class: 'gradient', text: fleet.fleet_name }), ' Fleet:'), reportCount, banCount));
  const [bansOk, reportsOk] = await reads;
  if (!fresh()) return;
  // A count the key is refused is left out, like its tab.
  if (!reportsOk) reportCount.remove();
  if (!bansOk) banCount.remove();
  await Promise.all([
    reportsOk && (async () => {
      try {
        const data = await api('reports.list', { fleetId, limit: 1000 });
        if (!fresh()) return;
        const count = list(data?.items).length;
        reportCount.replaceChildren(h('strong', { text: 'Reports: ' }), `${count.toLocaleString()}${count === 1000 ? '+' : ''}`);
      } catch (err) { if (fresh()) reportCount.replaceChildren(failure(err)); }
    })(),
    bansOk && (async () => {
      try {
        const data = await api('moderation.bans', { fleetId, include_revoked: true, include_expired: true });
        if (!fresh()) return;
        const rows = list(data?.bans);
        banCount.replaceChildren(h('strong', { text: 'Bans: ' }),
          `${rows.length.toLocaleString()} (${rows.filter(active).length.toLocaleString()} active)`);
      } catch (err) { if (fresh()) banCount.replaceChildren(failure(err)); }
    })(),
  ]);
}
