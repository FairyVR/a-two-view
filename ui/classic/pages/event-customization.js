// "/fleets/:id/events/:eventId/customization": the event's config, in the shared config editor.
// Called by events.js with { fleetId, fleet, eventId, event, base, rest, fresh },
// where `event` is the fleetEvents.get data and `base` is "#/fleets/<id>/events/<eventId>".
import { api, h, show } from '../lib.js';
import { configEditor, fleetNetvars, stationNetvars } from './config-editor.js';

export default function eventCustomization({ fleetId, eventId, event, fresh }) {
  const params = { fleetId, eventId };
  show(h('h1', { class: 'h1', text: 'Event Customization' }), configEditor({
    type: 'event',
    fresh,
    load: () => api('fleetEvents.config.get', params),
    save: (body) => api('fleetEvents.config.set', params, body),
    remove: (keys) => api('fleetEvents.config.delete', params, keys),
    // Netvars come from the event's station; for an event with none, as on the official page,
    // from the fleet's server events.
    netvars: () => (event?.station_id ? stationNetvars(event.station_id) : fleetNetvars(fleetId)),
  }));
}
