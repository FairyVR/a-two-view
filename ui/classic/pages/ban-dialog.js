// The "ban player" dialog, shared by the moderation and player pages. Not built yet.
// banDialog({ fleetId, username, onDone }): `username` pre-fills the name when the caller
// already knows who; `onDone()` runs after a ban was made, so the caller can redraw.
import { dialog, h, openDashboard } from '../lib.js';

export function banDialog() {
  dialog('Ban Player', (close) => [
    h('p', { text: 'Banning is not built in A-Two-View yet. It is available in the official dashboard.' }),
    h('footer', {},
      h('button', { class: 'btn filled-surface', type: 'button', text: 'Close', onclick: close }),
      h('button', { class: 'btn ghost-primary', type: 'button', text: 'Open the official dashboard', onclick: openDashboard })),
  ]);
}
