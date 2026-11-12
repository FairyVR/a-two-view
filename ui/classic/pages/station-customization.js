// "/fleets/:id/stations/:stationId/customization": the station's own config in the shared
// config editor, then the station config merged over the fleet's, as the official page shows.
// Called by stations.js with { fleetId, fleet, stationId, station, base, rest, fresh },
// where `station` is the station.get data and `base` is "#/fleets/<id>/stations/<stationId>".
import { api, failure, h, show } from '../lib.js';
import { configEditor, stationNetvars } from './config-editor.js';
import { parseConfig } from './config-diff.js';

export default function stationCustomization({ stationId, fresh }) {
  const pre = h('pre', { tabindex: '0' });
  const problem = h('div');
  let withFleet = {};
  let own = {};
  const drawMerged = () => { pre.textContent = JSON.stringify({ ...withFleet, ...own }, null, 2); };
  const loadMerged = async () => {
    try {
      const data = await api('station.config.get', { stationId, include_fleet_config: true, include_event_config: false });
      if (!fresh()) return;
      withFleet = parseConfig(data && typeof data === 'object' ? data : {});
      problem.replaceChildren();
      drawMerged();
    } catch (err) {
      if (fresh()) problem.replaceChildren(failure(err));
    }
  };
  show(h('h1', { class: 'h1', text: 'Customization' }), configEditor({
    type: 'station',
    fresh,
    load: () => api('station.config.get', { stationId, include_fleet_config: false, include_event_config: false }),
    save: (body) => api('station.config.set', { stationId }, body),
    remove: (keys) => api('station.config.delete', { stationId }, keys),
    netvars: () => stationNetvars(stationId),
    onsaved: loadMerged,
    onchange: (config) => { own = config; drawMerged(); },
  }), h('div', { class: 'config-merged' }, h('p', { text: 'Station + Fleet Config' }), problem, pre));
  loadMerged();
}
