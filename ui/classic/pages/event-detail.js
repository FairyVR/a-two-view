import { api, confirmDialog, dateTime, dialog, failure, h, list, loadingBar, parseTime, refreshButton, rerender, show, statusChip } from '../lib.js';
import { field, recurrence } from './event-form.js';

export default async function detail({ fleetId, eventId, event, fresh }) {
  const start = parseTime(event.start_time);
  const active = start <= Date.now() && start + Number(event.duration) * 60000 > Date.now();
  const row = (label, value) => h('tr', {}, h('th', { scope: 'row', text: label }), h('td', {}, value));
  const signups = h('section', { class: 'form' }, loadingBar('Loading signups'));
  const signup = () => {
    const modal = dialog('Signup Data', close => {
      const user = h('input', { class: 'input', name: 'user_id', required: true, type: 'text' });
      const data = h('input', { class: 'input', name: 'signup_data', type: 'text' });
      const status = h('div', { role: 'status' });
      const submit = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Submit' });
      return h('form', { class: 'form', onsubmit: async e => {
        e.preventDefault();
        if (!fresh()) return close();
        if (!user.value.trim()) return user.focus();
        submit.disabled = true;
        try {
          await api('fleetEvents.signup.add', { fleetId, eventId, userId: user.value.trim() }, data.value);
          if (!fresh()) return;
          close(); rerender();
        } catch (err) { if (fresh()) { status.replaceChildren(failure(err)); submit.disabled = false; } }
      } }, field('User ID', user), h('p', { class: 'status', text: 'API keys do not identify a signed-in player. Enter the user ID to sign up.' }),
      field('Provide any information necessary for event in the field below', data), status,
      h('footer', {}, h('button', { class: 'btn filled-surface', type: 'button', text: 'Cancel', onclick: close }), submit));
    });
    window.addEventListener('hashchange', () => modal.close(), { once: true });
  };
  show(h('h2', { class: 'h2' }, 'Welcome to ', h('span', { class: 'gradient cool', text: event.title })),
    h('table', { class: 'table event-details' }, h('tbody', {},
      row('Title', event.title ?? ''), row('Description', h('pre', { text: event.description ?? '' })), row('Start Time', dateTime(event.start_time)),
      row('Duration', active ? `${Math.max(0, Math.floor((start + Number(event.duration) * 60000 - Date.now()) / 60000))} minutes remaining` : `${event.duration ?? ''} minutes`),
      row('Recurring', recurrence(event)), row('Active', statusChip(active ? 'ok' : 'bad', active ? 'Active' : 'Inactive')),
      event.signups_open && row('Sign up', start <= Date.now() ? 'Signups are now closed' : h('button', { class: 'btn ghost-primary', type: 'button', text: 'Sign up', onclick: signup })))), signups);
  try {
    const data = await api('fleetEvents.signups', { fleetId, eventId });
    if (!fresh()) return;
    const entries = list(data?.signups);
    signups.replaceChildren(h('div', { class: 'toolbar' }, h('h3', { class: 'h3', text: `Signups (${entries.length})` }), refreshButton(rerender)),
      entries.length ? h('table', { class: 'table' }, h('thead', {}, h('tr', {}, h('th', { text: 'User ID' }), h('th', { text: 'Actions' }))),
        h('tbody', {}, entries.map(entry => h('tr', {}, h('td', { text: entry.user_id ?? '' }), h('td', {},
          h('button', { class: 'btn btn-sm ghost-error', type: 'button', text: 'Revoke Signup', onclick: () => confirmDialog('Revoke Signup', `Revoke signup for ${entry.user_id ?? 'this user'}?`, async () => {
            if (!fresh()) return;
            await api('fleetEvents.signup.remove', { fleetId, eventId, signup_id: entry.signup_id });
            if (!fresh()) return;
            rerender();
          }, { label: 'Revoke Signup' }) })))))) : h('p', { class: 'status', text: 'No signups yet.' }));
  } catch (err) { if (fresh()) signups.replaceChildren(failure(err)); }
}
