// "/fleets/:id/events/:eventId/customization" : not built yet.
// Called by events.js with { fleetId, fleet, eventId, event, base, rest, fresh },
// where `event` is the fleetEvents.get data and `base` is "#/fleets/<id>/events/<eventId>".
import { notBuilt } from '../lib.js';

export default () => notBuilt('Event Customization');
