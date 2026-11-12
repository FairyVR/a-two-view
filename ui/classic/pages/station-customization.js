// "/fleets/:id/stations/:stationId/customization" : not built yet.
// Called by stations.js with { fleetId, fleet, stationId, station, base, rest, fresh },
// where `station` is the station.get data and `base` is "#/fleets/<id>/stations/<stationId>".
import { notBuilt } from '../lib.js';

export default () => notBuilt('Station Customization');
