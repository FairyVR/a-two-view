// "/fleets/:id/stations/:stationId/admin-settings" : delete or move a station (official node 36;
// the Move Station dialog is in node 0).
import { api, appSettings, confirmDialog, dialog, failure, h, icon, loadingBar, openableFleets, refresh, show } from '../lib.js';

export default function stationAdminSettings({ fleetId, stationId }) {
  // After either change the station is gone from this fleet: go back to the table, with the fleet fetched anew.
  const leave = () => {
    location.hash = `#/fleets/${encodeURIComponent(fleetId)}/stations`;
    refresh();
  };
  const remove = () => confirmDialog('Are you sure you want to delete this station?',
    'This will also delete all server events and API keys associated with this station. '
      + 'This does not stop the server from running. This action cannot be reversed.',
    async () => {
      await api('station.delete', { stationId });
      leave();
    }, { word: 'confirm', label: 'Delete Station' });

  const move = () => dialog('Move Station', (close) => {
    const select = h('select', { class: 'select' });
    const status = h('div', {}, loadingBar('Loading fleets'));
    const go = h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Move Station', disabled: true });
    // Only fleets this key can open: fleet.list names every public fleet, and moving a station
    // into a fleet you cannot manage would leave you unable to see it.
    openableFleets().then((found) => {
      const fleets = found.sort((a, b) => String(a.fleet_name ?? '').localeCompare(String(b.fleet_name ?? '')));
      select.replaceChildren(...fleets.map((item) => h('option', { value: item.fleet_id, text: item.fleet_name ?? item.fleet_id })));
      // Start on the current fleet, so an untouched submit is harmless.
      select.value = fleetId;
      status.replaceChildren(...(found.truncated ? [h('p', { class: 'status', text: `The fleet list kept going past 1000 pages; only the first ${fleets.length} fleets you can open are listed.` })] : []));
      go.disabled = !fleets.length;
    }).catch((err) => status.replaceChildren(failure(err)));
    const submit = async (event) => {
      event.preventDefault();
      go.disabled = true;
      try {
        await api('station.update', { stationId }, { fleet_id: select.value, ensure_name_is_unique: true });
        close();
        leave();
      } catch (err) {
        status.replaceChildren(failure(err));
        go.disabled = false;
      }
    };
    return h('form', { class: 'form', onsubmit: submit },
      h('p', { text: 'This moves this station to a different fleet. Depending on the fleet you move it into, '
        + 'you may not have permissions to view this station anymore.' }),
      h('p', { class: 'status', text: 'Afterwards the station runs with that fleet\'s config under its own overrides, '
        + 'and only people with rights in that fleet can manage it. The move also asks the server to keep station '
        + 'names unique in that fleet.' }),
      h('label', { class: 'field' }, 'Fleet Name', select),
      status,
      h('footer', {}, h('button', { class: 'btn filled-surface', type: 'button', text: 'Cancel', onclick: close }), go));
  });

  // Everything here is one of the additional options; the tab is hidden while they are off,
  // and this covers a direct link to it.
  if (!appSettings.additionalOptions) {
    return show(h('h1', { class: 'h1 st-center', text: 'Station Admin Settings' }),
      h('p', { class: 'status st-center', text: 'Moving and deleting stations are additional options. Turn them on in Settings.' }));
  }
  show(
    h('h1', { class: 'h1 st-center', text: 'Station Admin Settings' }),
    h('div', { class: 'st-actions' },
      h('button', { class: 'btn ghost-error', type: 'button', text: 'Delete Station', onclick: remove }),
      h('button', { class: 'btn st-ghost-surface', type: 'button', onclick: move }, 'Migrate To Fleet', icon('folder-move'))),
  );
}
