const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

// Registry and API data are untrusted: always textContent, never innerHTML.
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function option(value, label, selected) {
  const node = el('option', label);
  node.value = value;
  node.selected = !!selected;
  return node;
}

// Destructive actions need a second click. (window.confirm is not available in every
// platform's webview, so it cannot be relied on here.)
function confirmed(button, idleLabel, armedLabel) {
  if (button.dataset.armed) {
    delete button.dataset.armed;
    button.textContent = idleLabel;
    return true;
  }
  button.dataset.armed = '1';
  button.textContent = armedLabel;
  setTimeout(() => {
    if (!button.dataset.armed) return;
    delete button.dataset.armed;
    button.textContent = idleLabel;
  }, 5000);
  return false;
}

let registry = []; // what the list shows: the full registry less the hidden endpoints
let fullRegistry = [];
let current = null;

// Hard-to-undo endpoints show only with the additional options on, as in classic: delete
// fleet, delete station, and station.update (classic's Move Station). The app refuses
// apiKeys.* for packs, so they never show.
const OPTIONAL = new Set(['fleet.delete', 'station.delete', 'station.update']);
async function applySettings() {
  const settings = await invoke('settings_get');
  registry = fullRegistry.filter((e) => !e.id.startsWith('apiKeys.') && (settings.additionalOptions || !OPTIONAL.has(e.id)));
  if (current && !registry.includes(current)) {
    current = null;
    $('call').hidden = true;
    $('empty').hidden = false;
  }
  renderList();
  return settings;
}

function setStatus(text, bad) {
  $('status').textContent = text;
  $('status').className = bad ? 'bad' : '';
}
const report = (err) => setStatus(String(err), true);

function renderList() {
  const words = $('filter').value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = registry.filter((e) => {
    const haystack = `${e.id} ${e.name} ${e.method} ${e.path} ${e.category}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  $('endpoints').replaceChildren(
    ...shown.map((e) => {
      const button = el('button', e.name);
      button.type = 'button';
      button.setAttribute('aria-current', String(e === current));
      button.append(el('small', `${e.method} ${e.path}`));
      if (e.status !== 'verified') button.append(el('small', e.status, 'unverified'));
      button.addEventListener('click', () => select(e));
      const item = el('li');
      item.append(button);
      return item;
    }),
  );
}

function select(endpoint) {
  current = endpoint;
  renderList();
  $('empty').hidden = true;
  $('call').hidden = false;
  $('title').textContent = `${endpoint.name} (${endpoint.id})`;
  $('route').textContent = `${endpoint.method} ${endpoint.path}`;
  $('description').textContent = `${endpoint.description} Needs scope ${endpoint.permission}.`;
  $('notes').textContent = endpoint.notes ?? '';

  const params = endpoint.params ?? [];
  $('params').hidden = !params.length;
  $('params').replaceChildren(
    el('legend', 'Parameters'),
    ...params.map((param) => {
      const input = el('input');
      input.name = param.name;
      input.required = param.required;
      input.autocomplete = 'off';
      if (param.example != null) input.placeholder = String(param.example);
      const label = el('label', `${param.name} (${param.in}${param.required ? ', required' : ''})`);
      label.append(input);
      return label;
    }),
  );

  const hasBody = endpoint.method !== 'GET';
  $('body-label').hidden = !hasBody;
  $('body').value = hasBody && endpoint.requestExample != null ? JSON.stringify(endpoint.requestExample, null, 2) : '';
  delete $('send').dataset.armed;
  $('send').textContent = 'Send';
  setStatus('');
  $('result').textContent = '';
}

async function loadCredentials() {
  const keys = await invoke('credentials_list');
  const chosen = $('credential').value;
  $('credential').replaceChildren(
    ...(keys.length ? keys.map((key) => option(key.id, key.label, key.id === chosen)) : [option('', 'No keys stored')]),
  );
}

async function send(event) {
  event.preventDefault();
  const params = {};
  for (const input of $('params').querySelectorAll('input')) {
    if (input.value !== '') params[input.name] = input.value;
  }
  let body = null;
  if (!$('body-label').hidden && $('body').value.trim()) {
    try {
      body = JSON.parse($('body').value);
    } catch (err) {
      return setStatus(`The body is not valid JSON: ${err.message}`, true);
    }
  }
  // Writes change live fleets, so they need a second look.
  if (current.method !== 'GET' && !confirmed($('send'), 'Send', `Click again to send ${current.method} to the live API`)) return;

  setStatus('Sending…');
  $('result').textContent = '';
  try {
    const res = await invoke('endpoint_call', {
      endpointId: current.id,
      credentialId: $('credential').value || null,
      params,
      body,
    });
    setStatus(`${res.status} in ${res.durationMs} ms`, !res.ok);
    $('result').textContent = typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2);
  } catch (err) {
    report(err);
  }
}

async function start() {
  const [list, packs, settings] = await Promise.all([
    invoke('registry_list'),
    invoke('ui_packs_list'),
    invoke('settings_get'),
  ]);
  fullRegistry = list;
  $('pack').replaceChildren(...packs.map((pack) => option(pack.id, pack.name, pack.id === settings.uiPack)));
  await applySettings();
  await loadCredentials();
}

$('filter').addEventListener('input', renderList);
$('call').addEventListener('submit', send);
$('keys').addEventListener('click', () => invoke('credentials_manage').catch(report));
$('settings').addEventListener('click', () => invoke('settings_open').catch(report));
$('pack').addEventListener('change', (e) => invoke('settings_update', { patch: { uiPack: e.target.value } }).catch(report));
// Keys and the additional options change in app windows, so look again on focus.
window.addEventListener('focus', () => Promise.all([loadCredentials(), applySettings()]).catch(report));
start().catch(report);
