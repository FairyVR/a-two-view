// "/fleets/:id/admin-settings" : rename or delete the fleet (official node 20). Node 20 also
// fetches roles.list, but never uses the answer, so classic does not fetch it.
import { api, appSettings, confirmDialog, h, icon, refresh, show } from '../lib.js';

// The official limits: the name must be longer than 3 and shorter than 25 characters.
const MIN = 3;
const MAX = 25;

export default function adminSettings({ fleetId, fleet }) {
  const input = h('input',
    { class: 'input', type: 'text', minlength: MIN, maxlength: MAX, placeholder: fleet.fleet_name ?? '', 'aria-label': 'New fleet name' });
  const update = h('button', { class: 'btn ghost-primary', type: 'button' }, 'Update Name', icon('rename'));
  const problems = h('div', { class: 'status bad', 'aria-live': 'polite' });
  const check = () => {
    const length = input.value.length;
    update.disabled = length <= MIN || length >= MAX;
    problems.replaceChildren(
      length <= MIN ? h('div', { text: `New name must be longer than ${MIN} characters` }) : '',
      length >= MAX ? h('div', { text: `New name must be shorter than ${MAX} characters` }) : '');
  };
  input.addEventListener('input', check);
  check();
  update.addEventListener('click', () => confirmDialog('Are you sure you want to change the name of this fleet?', '', async () => {
    const data = await api('fleet.update', { fleetId }, { fleet_name: input.value });
    // The official page treats any answer without `success` as a rejected name.
    if (!data?.success) throw new Error(`Invalid Name: fleet name must be between ${MIN} and ${MAX} characters.`);
    refresh();
  }));

  const remove = () => confirmDialog('Are you sure you want to delete this fleet?',
    'This will delete all of the following types of data associated with this fleet: Server Events; API keys; '
      + 'Roles, permissions, and their assignments to users; Fleet config; Stations. This cannot be reversed.',
    async () => {
      await api('fleet.delete', { fleetId });
      location.hash = '#/';
      refresh();
    }, { word: 'confirm', label: 'Delete Fleet' });

  show(
    h('h1', { class: 'h1 st-center', text: 'Fleet Admin Settings' }),
    h('div', { class: 'card' },
      h('div', { class: 'h3', text: 'Change Fleet Name' }),
      h('div', { class: 'st-actions st-start' }, input, update),
      problems),
    // Deleting a fleet cannot be undone, so it is one of the additional options (off by default).
    appSettings.additionalOptions && h('div', { class: 'st-actions' },
      h('button', { class: 'btn ghost-error', type: 'button', onclick: remove }, 'Delete Fleet', icon('trash'))),
  );
}
