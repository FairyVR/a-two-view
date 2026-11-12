// Shared create/setup fields. Schedule times are UTC, matching the dashboard's cron builder.
import { h, list, parseTime } from '../lib.js';

const TYPES = [['None', 'None (Default)'], ['competitive', 'Competitive'], ['social', 'Social'], ['parkour', 'Parkour'], ['racing', 'Racing'], ['scraprun', 'Scraprun'], ['capture_the_beacon', 'Capture The Beacon']];
const LOCATIONS = [['None', 'None (Default)'], ['driftball_district', 'Driftball District'], ['driftball_annex', 'Driftplex'], ['club_district', 'Club District'], ['scraprun_district', 'Scraprun District'], ['parkour_district', 'Parkour District'], ['station_spine', 'Station Spine']];
const ALLOWED = {
  competitive: ['station_spine', 'none'], social: ['driftball_annex', 'none'],
  parkour: ['driftball_district', 'driftball_annex', 'scraprun_district', 'station_spine', 'none'],
  racing: ['driftball_annex', 'none'], capture_the_beacon: ['driftball_annex', 'scraprun_district', 'none'], general: ['none'],
};
export const field = (label, input) => h('label', { class: 'field' }, label, input);
const input = (name, type, value, extra = {}) => h('input', { class: 'input', name, type, value, ...extra });
function select(name, options, value) {
  const node = h('select', { class: 'select', name }, options.map(([id, label]) => h('option', { value: id, text: label })));
  node.value = value;
  return node;
}
function switchField(label, name, checked) {
  const node = input(name, 'checkbox');
  node.checked = !!checked;
  node.setAttribute('role', 'switch');
  return { node, label: h('label', { class: 'toggle' }, node, label) };
}
export function eventFields(event, fleet, creating = false) {
  const time = event.start_time ? parseTime(event.start_time) : Date.now();
  const local = Number.isNaN(time) ? '' : new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const title = input('title', 'text', event.title ?? '', { required: true, placeholder: 'Enter event name...' });
  const description = h('textarea', { class: 'textarea', name: 'description', rows: 4, text: event.description ?? '', placeholder: 'Enter a description for your event...' });
  const duration = input('duration', 'number', event.duration ?? 60, { required: true, min: 1, step: 1 });
  const start = input('start_time', 'datetime-local', local, { required: true });
  const recurring = switchField('Recurring', 'recurring', event.recurring);
  const parts = String(event.schedule ?? '').split(' ');
  const mode = parts.length !== 5 || parts[4] === '*' && parts[2] === '*' ? 'Daily' : parts[2] !== '*' ? 'Monthly' : parts[4].includes(',') ? 'Custom' : 'Weekly';
  const repeat = select('repeat', ['Daily', 'Weekly', 'Monthly', 'Custom'].map(v => [v, v]), mode);
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((name, i) => {
    const control = input(`day-${i}`, 'checkbox');
    control.checked = parts.length === 5 && parts[4] !== '*' ? parts[4].split(',').includes(String(i)) : i === new Date(time).getUTCDay();
    return { control, label: h('label', {}, control, name) };
  });
  const dayFields = h('fieldset', { class: 'event-days' }, h('legend', { text: 'Repeat on (UTC)' }), days.map(day => day.label));
  const schedule = h('div', { class: 'form' }, field('Recur when?', repeat), dayFields,
    h('p', { class: 'status', text: 'Repeats at the selected start time in UTC.' }));
  let scheduleChanged = creating;
  for (const node of [start, recurring.node, repeat, ...days.map(day => day.control)]) node.addEventListener('change', () => { scheduleChanged = true; });
  function scheduling() { schedule.hidden = !recurring.node.checked; dayFields.hidden = repeat.value !== 'Custom'; }
  recurring.node.addEventListener('change', scheduling);
  repeat.addEventListener('change', scheduling);
  scheduling();
  const type = select('event_type', creating ? [['None', 'General (Default)'], ...TYPES.slice(1)] : TYPES, event.event_type ?? 'None');
  const location = select('event_location', LOCATIONS, event.event_location ?? 'None');
  // Preserve existing values outside the dashboard's selectable set.
  for (const [node, value] of [[type, event.event_type], [location, event.event_location]]) {
    if (value && !Array.from(node.options).some(o => o.value === value)) node.append(h('option', { value, text: value }));
    node.value = value ?? 'None';
  }
  const warning = h('p', { class: 'status bad', text: 'This event_type and event_location are not compatible, no announcement will be made.' });
  const scraprun = h('p', { class: 'status', text: 'Scraprun events do not need to specify location' });
  function announcement() {
    location.disabled = type.value === 'scraprun';
    scraprun.hidden = !location.disabled;
    warning.hidden = location.disabled || type.value === 'None' || location.value === 'None' || !!ALLOWED[type.value]?.includes(location.value);
  }
  type.addEventListener('change', announcement);
  location.addEventListener('change', announcement);
  announcement();
  const specific = switchField('Station Specific', 'station_specific', event.station_id != null);
  const stations = list(fleet.stations).filter(s => s.online || s.station_id === event.station_id).sort((a, b) => String(a.station_name).localeCompare(String(b.station_name)));
  const station = select('station_id', [['', '-- Select Station --'], ...stations.map(s => [s.station_id, s.station_name ?? s.station_id])], event.station_id ?? '');
  if (event.station_id && !stations.some(s => s.station_id === event.station_id)) { station.append(h('option', { value: event.station_id, text: event.station_id })); station.value = event.station_id; }
  const stationField = field('Station', station);
  function stationVisibility() { stationField.hidden = !specific.node.checked; station.required = specific.node.checked; }
  specific.node.addEventListener('change', stationVisibility);
  stationVisibility();
  const publicEvent = switchField('Public', 'public', event.public ?? true);
  const signups = switchField('Open for signup', 'signups_open', event.signups_open ?? true);
  const card = (label, ...nodes) => h('section', { class: 'card' }, h('h3', { class: 'h3', text: label }), ...nodes);
  const node = h('div', { class: 'form' },
    card('Event Information', field('Event Name', title), field('Event Description', description)),
    card('Event Scheduling', field('Event Duration', duration), h('p', { class: 'status', text: 'Defined in minutes. 1 day = 1440 minutes, 1 week = 10080' }), field('Event Start Time', start), h('p', { class: 'status', text: 'tip: use the arrow keys ↑ ↓ for the above UI' }), recurring.label, schedule),
    card('Event Announcement', h('p', { text: 'Determines the in-station voiceline from G.A.I.A.' }), field('Event Type', type), field('Event Location', location), scraprun, warning),
    card('Event Settings', specific.label, h('p', { class: 'status', text: 'Whether the event should take place on a specific server, or be fleet-wide' }), stationField, publicEvent.label, h('p', { class: 'status', text: 'Off: only visible to those who can edit the event.' }), signups.label));
  return { node, values() {
    const date = new Date(start.value);
    const day = repeat.value === 'Monthly' ? date.getUTCDate() : '*';
    const selected = days.flatMap((d, i) => d.control.checked ? [i] : []);
    const weekdays = repeat.value === 'Weekly' ? date.getUTCDay() : repeat.value === 'Custom' ? (selected.length ? selected.join(',') : date.getUTCDay()) : '*';
    return {
      title: title.value, description: description.value, duration: Number(duration.value), start_time: date.toISOString(),
      recurring: recurring.node.checked, schedule: !scheduleChanged && event.schedule ? event.schedule : `${date.getUTCMinutes()} ${date.getUTCHours()} ${day} * ${weekdays}`,
      public: publicEvent.node.checked, signups_open: signups.node.checked, station_id: specific.node.checked ? station.value : null,
      event_type: type.value === 'None' ? null : type.value, event_location: location.value === 'None' ? null : location.value,
    };
  } };
}

export function recurrence(event) {
  if (!event.recurring) return 'No';
  const parts = String(event.schedule ?? '').split(' ');
  if (parts.length !== 5) return event.schedule || 'Yes';
  const [minute, hour, day, month, weekdays] = parts;
  const time = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')} UTC`;
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && month === '*') {
    if (day === '*' && weekdays === '*') return `Daily at ${time}`;
    if (/^\d+$/.test(day) && weekdays === '*') return `Monthly on day ${day} at ${time}`;
    if (day === '*' && /^[0-6](,[0-6])*$/.test(weekdays)) return `Every ${weekdays.split(',').map(d => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]).join(', ')} at ${time}`;
  }
  return `Cron: ${event.schedule} (UTC)`;
}
