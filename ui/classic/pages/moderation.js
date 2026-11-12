import { api, failure, h, icon, list, loadingBar, show, subtabs, tab } from '../lib.js';
import bans from './moderation-bans.js';
import reports from './moderation-reports.js';
import { active } from './moderation-common.js';

export default async function moderation(context) {
  const { fleetId, fleet, base, rest, fresh } = context;
  const section = rest[0];
  subtabs(h('span', { class: 'tab eyebrow', text: 'Moderation' }),
    tab(`${base}/moderation/bans`, section === 'bans', icon('stadium'), 'Bans'),
    tab(`${base}/moderation/reports`, section === 'reports', icon('account-alert'), 'Reports'));
  if (rest.length > 1) return show(failure('There is no such moderation page.'));
  if (section === 'bans') return bans(context);
  if (section === 'reports') return reports(context);
  if (section) return show(failure('There is no such moderation page.'));
  const reportCount = h('div', {}, loadingBar('Loading reports'));
  const banCount = h('div', {}, loadingBar('Loading bans'));
  show(h('div', { class: 'mod-summary' }, h('h2', { class: 'h2' }, 'On ',
    h('span', { class: 'gradient', text: fleet.fleet_name }), ' Fleet:'), reportCount, banCount));
  await Promise.all([
    (async () => {
      try {
        const data = await api('reports.list', { fleetId, limit: 1000 });
        if (!fresh()) return;
        const count = list(data?.items).length;
        reportCount.replaceChildren(h('strong', { text: 'Reports: ' }), `${count.toLocaleString()}${count === 1000 ? '+' : ''}`);
      } catch (err) { if (fresh()) reportCount.replaceChildren(failure(err)); }
    })(),
    (async () => {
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
