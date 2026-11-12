// Shared with player pages: username optionally pre-fills the player;
// onDone() optionally runs after a successful ban.
import { api, confirmDialog, failure, h, list } from '../lib.js';
import { button, field, modal } from './moderation-common.js';

export function banDialog({ fleetId, username, onDone }) {
  return modal('Ban player by username', (close, fresh) => {
    const names = h('datalist', { id: 'mod-player-names' });
    const name = h('input', { class: 'input', type: 'search', required: true, value: username ?? '',
      list: 'mod-player-names', placeholder: 'Search for a user...' });
    const reason = h('textarea', { class: 'input', required: true, placeholder: 'Write reason for ban here...' });
    const duration = h('select', { class: 'select' },
      [[30, '30 Minutes'], [60, '1 Hour'], [1440, '1 Day'], [10080, '7 Days'], [43200, '30 Days'],
        [-1, 'Permanent'], ['custom', 'Custom']].map(([value, text]) => h('option', { value, text })));
    const minutes = h('input', { class: 'input', type: 'number', min: 1, step: 1, value: 30 });
    const custom = field('Custom value is in minutes', minutes);
    custom.hidden = true;
    duration.addEventListener('change', () => { custom.hidden = duration.value !== 'custom'; });
    const status = h('div');
    let ticket = 0;
    name.addEventListener('input', async () => {
      const request = ++ticket;
      if (!name.value.trim()) return names.replaceChildren();
      try {
        const data = await api('player.search', { username: name.value });
        if (!fresh() || request !== ticket) return;
        names.replaceChildren(...list(data?.items).filter(value => typeof value === 'string')
          .slice(0, 10).map(value => h('option', { value })));
        status.replaceChildren();
      } catch (err) { if (fresh() && request === ticket) status.replaceChildren(failure(err)); }
    });
    let pending = false;
    const submit = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Ban' });
    return h('form', { class: 'form', onsubmit: event => {
      event.preventDefault();
      if (!fresh() || pending) return;
      const amount = Number(duration.value === 'custom' ? minutes.value : duration.value);
      if (!name.value.trim() || !reason.value.trim() || !Number.isInteger(amount) ||
          (amount <= 0 && duration.value !== '-1')) return status.replaceChildren(failure('Enter a positive duration in minutes.'));
      const body = { username: name.value.trim(), reason: reason.value, duration: amount };
      confirmDialog('Are you sure?', `Are you sure you want to ban ${body.username}?`, async () => {
        if (!fresh()) throw new Error('This dialog is no longer current.');
        pending = true;
        submit.disabled = true;
        try {
          await api('moderation.banByUsername', { fleetId }, body);
          if (!fresh()) return;
          close();
          onDone?.();
        } finally { pending = false; if (fresh()) submit.disabled = false; }
      }, { label: 'Ban' });
    } }, field('Banning:', name), names, field('Reason for Ban', reason), field('Duration of Ban', duration), custom,
    status, h('footer', {}, button('Close', close), submit));
  });
}
