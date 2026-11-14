// Role presets: which fleet tabs are offered, in what order, and the page a fleet opens on.
// A preset only changes what is offered: every URL still works, and a tab the key is refused
// is still hidden by fleetRefused. See A2-View-Vault/Design/Presets.md.
import { prefs } from './lib.js';

export const PRESETS = {
  full: { label: 'Full dashboard', tabs: null, landing: null }, // null: every official tab, overview
  moderator: { label: 'Moderator', tabs: ['mod-desk', 'moderation', 'players', 'server-events'], landing: 'mod-desk' },
  events: { label: 'Event host', tabs: ['event-desk', 'events', 'stations', 'server-events'], landing: 'event-desk' },
};

export const presetId = () => (Object.hasOwn(PRESETS, prefs.get('preset')) ? prefs.get('preset') : 'full');
export const currentPreset = () => PRESETS[presetId()];
