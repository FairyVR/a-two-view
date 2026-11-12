// "/fleets/:id/customization": the fleet's config, in the shared config editor.
// Called by main.js with { fleetId, fleet, base, rest, fresh }.
import { api, h, refresh, show } from '../lib.js';
import { configEditor, fleetNetvars } from './config-editor.js';

export default function customization({ fleetId, fresh }) {
  show(h('h1', { class: 'h1', text: 'Customization' }), configEditor({
    type: 'fleet',
    fresh,
    load: () => api('fleet.config.get', { fleetId }),
    save: (body) => api('fleet.config.set', { fleetId }, body),
    remove: (keys) => api('fleet.config.delete', { fleetId }, keys),
    netvars: () => fleetNetvars(fleetId),
    onsaved: refresh, // the cached fleet holds the config too (colours on the fleet page)
  }));
}
