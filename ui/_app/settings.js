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
// Both changes below reload the main window. Asked in the page: window.confirm is unreliable in webviews.
function confirmReload() {
  const dialog = $('reload');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
}
$('pack').addEventListener('change', async (event) => {
  const uiPack = event.target.value;
  if (!(await confirmReload())) return load().catch(report);
  invoke('settings_update', { patch: { uiPack } }).then(() => setStatus('Interface changed.'), report);
});
$('additional').addEventListener('change', async (event) => {
  const on = event.target.checked;
  if (!(await confirmReload())) { event.target.checked = !on; return; }
  invoke('options_set', { additionalOptions: on }).then(
    () => setStatus(on ? 'Additional options are on.' : 'Additional options are off.'),
    (err) => { event.target.checked = !on; report(err); },
  );
});
const size = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB`
  : `${(bytes / 1048576).toFixed(1)} MB`);
async function loadData() {
  const report = await invoke('data_report');
  $('config-dir').textContent = report.configDir;
  $('config-files').textContent = report.configFiles.length
    ? `(${report.configFiles.map((file) => `${file.name}, ${size(file.bytes)}`).join('; ')})` : '(nothing yet)';
  $('web-dir').textContent = report.webDataDir;
  $('web-size').textContent = `(${size(report.webDataBytes)})`;
  $('keys-count').textContent = `You have ${report.keys} key${report.keys === 1 ? '' : 's'} stored.`;
}
// Interface preferences live in this app's local web storage, which this window shares.
$('forget').addEventListener('click', () => {
  try {
    localStorage.clear();
    setStatus('Saved preferences forgotten. The interface starts fresh the next time it loads.');
  } catch (err) { report(err); }
});

// The UI can be changed from the main window too, so look again when this one is focused.
// Not while a reload is being confirmed: that would reset the choice being asked about.
window.addEventListener('focus', () => $('reload').open || Promise.all([load(), loadData()]).catch(report));

Promise.all([load(), loadData()]).catch(report);
