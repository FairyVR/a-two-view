import { api, dateTime, dialog, failure, h, icon, list, loadingBar, parseTime, prefs, refreshButton, rerender, show, statusChip, subtabs, tab, toggle } from '../lib.js';
import { eventFields, recurrence } from './event-form.js';
import detail from './event-detail.js';
import setup from './event-setup.js';
import customization from './event-customization.js';

// Shared with the event desk.
export function createEventDialog({ fleetId, fleet, fresh }) {
  const modal = dialog('Create New Event', close => {
    const fields = eventFields({}, fleet, true);
    const status = h('div', { role: 'status' });
    const submit = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Create Event' });
    return h('form', { class: 'form', onsubmit: async e => {
      e.preventDefault();
      if (!fresh()) return close();
      submit.disabled = true;
      try {
        const values = fields.values();
        // Optional null query parameters are omitted; create's body is the empty config map.
        const params = Object.fromEntries(Object.entries({ fleetId, ...values }).filter(([, value]) => value !== null));
        await api('fleetEvents.create', params, {});
        if (!fresh()) return;
        close(); rerender();
      } catch (err) { if (fresh()) { status.replaceChildren(failure(err)); submit.disabled = false; } }
    } }, fields.node, h('p', { class: 'status', text: "Config can be added by clicking the event after it's created." }), status,
    h('footer', {}, h('button', { class: 'btn filled-surface', type: 'button', text: 'Cancel', onclick: close }), submit));
  });
  window.addEventListener('hashchange', () => modal.close(), { once: true });
}

export default async function events({ fleetId, fleet, base, rest, fresh }) {
  if (rest.length) {
    const [eventId, section, ...tail] = rest;
    show(loadingBar('Loading event'));
    try {
      const event = await api('fleetEvents.get', { eventId });
      if (!fresh()) return;
      if (!event?.event_id) return show(failure('Event not found.'));
      const eventBase = `${base}/events/${encodeURIComponent(eventId)}`;
      subtabs(
        tab(eventBase, false, h('span', { class: 'eyebrow', text: 'Event' }), h('span', { class: 'gradient', text: event.title })),
        tab(eventBase, !section, 'Home'), tab(`${eventBase}/setup`, section === 'setup', icon('application-braces-outline'), 'Setup'),
        tab(`${eventBase}/customization`, section === 'customization', icon('palette'), 'Customization'));
      const page = !section ? detail : section === 'setup' ? setup : section === 'customization' ? customization : null;
      if (!page || tail.length) return show(failure('There is no such event page.'));
      return page({ fleetId, fleet, eventId, event, base: eventBase, rest: tail, fresh });
    } catch (err) { if (fresh()) show(failure(err)); }
    return;
  }
  const create = () => createEventDialog({ fleetId, fleet, fresh });
  const heading = h('header', { class: 'events-heading' }, h('h1', { class: 'h1', text: 'Fleet Events' }), h('p', { text: 'Create and modify fleet events.' }));
  const limit = ['20', '50', '100'].includes(prefs.get('eventLimit')) ? prefs.get('eventLimit') : '20';
  const limitSelect = h('select', { class: 'select', onchange: (e) => { prefs.set('eventLimit', e.target.value); rerender(); } },
    ['20', '50', '100'].map((value) => h('option', { value, text: value })));
  limitSelect.value = limit;
  const toolbar = h('div', { class: 'toolbar' },
    h('button', { class: 'btn ghost-primary', type: 'button', onclick: create }, 'Create new Event', icon('plus')),
    toggle('View Past Events', 'pastEvents'),
    h('label', {}, 'Number of events to load ', limitSelect),
    refreshButton(rerender));
  show(heading, toolbar, loadingBar('Loading events'));
  try {
    const data = await api('fleetEvents.list', { fleetId, get_past_events: prefs.get('pastEvents') === '1', limit: Number(limit) });
    if (!fresh()) return;
    const rows = list(data?.events).map(event => {
      const start = parseTime(event.start_time);
      const end = start + Number(event.duration) * 60000;
      const ongoing = start <= Date.now() && end > Date.now();
      return h('tr', { onclick: e => { if (!e.target.closest('a')) location.hash = `${base}/events/${encodeURIComponent(event.event_id)}`; } },
        h('td', {}, h('a', { href: `${base}/events/${encodeURIComponent(event.event_id)}`, text: event.title ?? event.event_id })),
        h('td', { class: 'event-description', text: String(event.description ?? '').split('\n')[0] }),
        h('td', {}, ongoing ? statusChip('ok', 'Event ongoing', `Event Ongoing! Ends ${dateTime(new Date(end).toISOString())}`) : dateTime(event.start_time)),
        h('td', { text: `${event.duration ?? ''} minutes` }), h('td', { text: recurrence(event) }));
    });
    show(heading, toolbar, h('div', { class: 'events-table' }, h('table', { class: 'table interactive' },
      h('thead', {}, h('tr', {}, ['Event Title', 'Description', 'Start Time', 'Duration', 'Recurring'].map(text => h('th', { text })))),
      h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 5, text: 'No Events Found' }))))));
  } catch (err) { if (fresh()) show(heading, toolbar, failure(err)); }
}
