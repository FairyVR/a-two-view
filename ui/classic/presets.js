// Role presets: which fleet tabs are offered, in what order, and the page a fleet opens on.
// A preset only changes what is offered: every URL still works, and a tab the key is refused
// is still hidden by fleetRefused. See A2-View-Vault/Design/Presets.md.
import { prefs } from './lib.js';

export const PRESETS = {
  full: { label: 'Full dashboard', tabs: null, landing: null }, // null: every official tab, overview
  moderator: { label: 'Moderator', tabs: ['mod-desk', 'moderation', 'players', 'server-events'], landing: 'mod-desk' },
  events: { label: 'Event host', tabs: ['event-desk', 'events', 'stations', 'server-events'], landing: 'event-desk' },
  custom: { label: 'Custom', tabs: null, landing: null }, // the user's own, from the `customPreset` preference
};

// The custom preset, as saved by its dialog: { tabs: [slug], landing: slug | null, labels: { slug: name } }.
// Anything unreadable falls back to the full dashboard; main.js drops slugs it does not know.
export function customPreset() {
  let saved = null;
  try { saved = JSON.parse(prefs.get('customPreset') ?? 'null'); } catch { /* unreadable: start over */ }
  const ok = saved && Array.isArray(saved.tabs);
  const labels = ok && saved.labels && typeof saved.labels === 'object' ? saved.labels : {};
  return { label: 'Custom', tabs: ok ? saved.tabs.filter((slug) => typeof slug === 'string') : null,
    landing: ok && typeof saved.landing === 'string' ? saved.landing : null,
    labels: Object.fromEntries(Object.entries(labels).filter(([, name]) => typeof name === 'string' && name.trim())) };
}
export const saveCustomPreset = (preset) => prefs.set('customPreset', JSON.stringify(preset));

export const presetId = () => {
  if (document.documentElement?.hasAttribute('data-classic-home')) return 'full';
  const saved = prefs.get('preset');
  return Object.hasOwn(PRESETS, saved) ? saved : 'full';
};
export const currentPreset = () => (presetId() === 'custom' ? customPreset() : PRESETS[presetId()]);
