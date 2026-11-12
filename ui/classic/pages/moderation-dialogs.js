import { ago, api, confirmDialog, failure, h, list, loadingBar, rerender } from '../lib.js';
import { active, badge, button, cell, detailRow, modal, table } from './moderation-common.js';

export function banHistoryDialog({ fleetId, userId, username }) {
  const content = h('div', {}, loadingBar('Loading ban history'));
  const node = modal(`Ban History for ${username ?? userId}`, (close, fresh) => {
    // Start after modal() has installed its lifetime guard.
    queueMicrotask(async () => {
      try {
        // player.bans lacks the registry flags required to include old bans.
        const data = await api('moderation.bans', { fleetId, include_revoked: true, include_expired: true });
        if (!fresh()) return;
        const rows = list(data?.bans).filter(ban => ban.user_id === userId);
        content.replaceChildren(table(['Ban Id', 'Username', 'Reason', 'Expires', 'Status'],
          h('tbody', {}, rows.length ? rows.map(ban => h('tr', {},
            h('td', {}, button(ban.ban_id, () => banDetailsDialog({ fleetId, banId: ban.ban_id }))),
            cell(ban.username), cell(ban.reason), cell(ban.expiration ? ago(ban.expiration) : 'Permanent'),
            h('td', {}, badge(ban)))) : h('tr', {}, h('td', { colspan: 5, text: 'No bans found.' })))));
      } catch (err) { if (fresh()) content.replaceChildren(failure(err)); }
    });
    return [content, h('footer', {}, button('Close', close))];
  });
  return node;
}

export function banDetailsDialog({ fleetId, banId }) {
  return modal('Ban Details', (close, fresh) => {
    const content = h('div', {}, loadingBar('Loading ban details'));
    queueMicrotask(async () => {
      try {
        const ban = await api('moderation.getBan', { fleetId, banId });
        if (!fresh()) return;
        let editing = false;
        const draw = () => {
          const reason = h('input', { class: 'input', value: ban.reason ?? '', 'aria-label': 'Ban Reason' });
          const duration = h('input', { class: 'input', type: 'number', step: 1,
            value: ban.duration ?? -1, required: true, 'aria-label': 'Ban Duration (in minutes)' });
          const comments = h('textarea', { class: 'input', 'aria-label': 'Ban Comments', text: ban.comments ?? '' });
          const status = h('div');
          const unban = button('Unban', () => confirmDialog('Are you sure?',
            `Are you sure you want to unban ${ban.username ?? ban.user_id}?`, async () => {
              if (!fresh()) throw new Error('This dialog is no longer current.');
              await api('moderation.unban', { fleetId, userId: ban.user_id });
              if (!fresh()) return;
              close(); rerender();
            }, { label: 'Unban' }), 'ghost-secondary');
          const submit = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Submit' });
          content.replaceChildren(h('form', { class: 'form', onsubmit: event => {
            event.preventDefault();
            if (!fresh() || !editing) return;
            const body = { reason: reason.value, duration: Number(duration.value), comments: comments.value };
            if (!Number.isFinite(body.duration)) return status.replaceChildren(failure('Enter a duration in minutes.'));
            confirmDialog('Update ban?', 'Apply these changes to the ban?', async () => {
              if (!fresh()) throw new Error('This dialog is no longer current.');
              await api('moderation.updateBan', { fleetId, banId }, body);
              if (!fresh()) return;
              close(); rerender();
            }, { label: 'Submit' });
          } }, h('div', { class: 'mod-table' }, h('table', { class: 'table' }, h('tbody', {},
            detailRow('Ban Id', ban.ban_id),
            ban.username && detailRow('Banned User', ban.username), detailRow('Banned User Id', ban.user_id),
            ban.created_by && detailRow('Banned by Id', ban.created_by),
            detailRow('Ban Reason', editing ? reason : ban.reason), detailRow('Ban Created At', ago(ban.timestamp)),
            detailRow('Ban Expiration', ban.expiration ? ago(ban.expiration) : 'Permanent'),
            detailRow('Ban Duration', editing ? h('div', {}, duration,
              h('p', { text: 'In minutes; negative values will result in a permanent ban.' })) :
              ban.duration === -1 ? 'Permanent' : `${ban.duration ?? ''} minutes`),
            detailRow('Revoked', h('div', {}, String(!!ban.revoked), editing && active(ban) && unban)),
            detailRow('Fleet Id', ban.fleet_id ?? fleetId), detailRow('Ban Comments', editing ? comments : ban.comments)))),
          status, h('footer', {}, button(editing ? 'Cancel' : 'Close', close),
            button('Show Ban History', () => banHistoryDialog({ fleetId, userId: ban.user_id, username: ban.username })),
            editing ? submit : button('Modify', () => { editing = true; draw(); }, 'ghost-primary'))));
        };
        draw();
      } catch (err) { if (fresh()) content.replaceChildren(failure(err), button('Close', close)); }
    });
    return content;
  });
}

export function reportDetailsDialog({ fleetId, report }) {
  return modal('Report Details', (close, fresh) => {
    const content = h('div');
    let editing = false;
    const link = (id, text) => h('a', {
      href: `#/fleets/${encodeURIComponent(fleetId)}/players/${encodeURIComponent(id)}`, text: text ?? id,
    });
    const draw = () => {
      const comments = h('textarea', { class: 'input', text: report.comments ?? '', 'aria-label': 'Report Comments' });
      const status = h('div');
      const submit = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Submit' });
      content.replaceChildren(h('form', { class: 'form', onsubmit: async event => {
        event.preventDefault();
        if (!fresh() || !editing) return;
        submit.disabled = true;
        try {
          await api('reports.update', { fleetId, reportId: report.report_id }, { comments: comments.value });
          if (!fresh()) return;
          close(); rerender();
        } catch (err) { if (fresh()) { status.replaceChildren(failure(err)); submit.disabled = false; } }
      } }, h('div', { class: 'mod-table' }, h('table', { class: 'table' }, h('tbody', {},
        detailRow('Report Id', report.report_id), detailRow('Reported User', link(report.reported_player_id, report.reported_username)),
        report.reporting_player_id && detailRow('Reported by', link(report.reporting_player_id, report.reporting_username)),
        detailRow('Report Reason', report.reason), detailRow('Report Created At', ago(report.created)),
        detailRow('Fleet Id', report.fleet_id ?? fleetId), detailRow('Report Comments', editing ? comments : report.comments)))),
      status, h('footer', {}, button(editing ? 'Cancel' : 'Close', close),
        editing ? submit : button('Modify', () => { editing = true; draw(); }, 'ghost-primary'),
        button('Delete', () => confirmDialog('Are you sure?', 'Are you sure you want to delete this report?', async () => {
          if (!fresh()) throw new Error('This dialog is no longer current.');
          await api('reports.delete', { fleetId, reportId: report.report_id });
          if (!fresh()) return;
          close(); rerender();
        }, { label: 'Delete' }), 'filled-error'))));
    };
    draw();
    return content;
  });
}
