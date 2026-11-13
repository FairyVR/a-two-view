// The app-owned settings window. It is not part of any UI pack.
const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

function setStatus(text, bad) {
  $('status').textContent = text;
  $('status').className = bad ? 'bad' : '';
}
const report = (err) => setStatus(String(err?.message ?? err), true);

async function load() {
  const [settings, packs] = await Promise.all([invoke('settings_get'), invoke('ui_packs_list')]);
  $('pack').replaceChildren(...packs.map((pack) => {
    const option = document.createElement('option');
    option.value = pack.id;
    option.textContent = pack.name;
    option.selected = pack.id === settings.uiPack;
    return option;
  }));
  $('additional').checked = !!settings.additionalOptions;
}

$('dashboard').addEventListener('click', () => invoke('dashboard_open').catch(report));
$('keys').addEventListener('click', () => invoke('credentials_manage').catch(report));
$('pack').addEventListener('change', (event) =>
  invoke('settings_update', { patch: { uiPack: event.target.value } }).then(() => setStatus('Interface changed.'), report));
$('additional').addEventListener('change', (event) => {
  const on = event.target.checked;
  invoke('options_set', { additionalOptions: on }).then(
    () => setStatus(on ? 'Additional options are on.' : 'Additional options are off.'),
    (err) => { event.target.checked = !on; report(err); },
  );
});
// The UI can be changed from the main window too, so look again when this one is focused.
window.addEventListener('focus', () => load().catch(report));

load().catch(report);
