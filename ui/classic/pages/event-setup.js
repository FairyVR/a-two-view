import { api, confirmDialog, failure, h, rerender, show } from '../lib.js';
import { eventFields } from './event-form.js';

export default function setup({ fleetId, fleet, eventId, event, base, fresh }) {
  const fields = eventFields(event, fleet);
  const status = h('div', { role: 'status' });
  const save = h('button', { class: 'btn btn-lg ghost-primary', type: 'submit', text: 'Save' });
  const remove = h('button', { class: 'btn btn-lg ghost-error', type: 'button', text: 'Delete Event', onclick: () => {
    confirmDialog('Are you sure?', 'Are you sure you want to delete this event?', async () => {
      if (!fresh()) return;
      await api('fleetEvents.delete', { fleetId, eventId });
      if (!fresh()) return;
      location.hash = base.slice(0, base.lastIndexOf('/'));
    }, { label: 'Delete Event' });
  } });
  show(h('h1', { class: 'h1', text: 'Event Setup' }), h('form', { class: 'form', onsubmit: async e => {
    e.preventDefault();
    if (!fresh()) return;
    save.disabled = true;
    try {
      await api('fleetEvents.update', { fleetId, eventId }, { fleet_id: fleetId, event_id: eventId, ...fields.values() });
      if (!fresh()) return;
      rerender();
    } catch (err) { if (fresh()) { status.replaceChildren(failure(err)); save.disabled = false; } }
  } }, h('footer', {}, remove, save), status, fields.node));
}
