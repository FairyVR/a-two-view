// Classic: mirrors the official A2 station dashboard. This file is the router and start-up;
// each page is a file in pages/. Layout notes and what each official page does are in
// A2-View-Vault/Design/Dashboard Reference.md.
import { $, api, appSettings, failure, fleetRefused, forgetAnswers, loadMethods, h, icon, invoke, loadingBar, manageKeys, prefs, show, subtabs, tab }
  from './lib.js';
import home, { resetHome } from './pages/home.js';
import overview from './pages/overview.js';
import { PRESETS, currentPreset, presetId } from './presets.js';
import { customPresetDialog } from './custom-preset.js';

// Same order, labels and icons as the official fleet menu. The official dashboard hides
// tabs the signed-in user lacks a scope for; an API key's scopes are not listed anywhere, so
// a tab is hidden only once its read answered 401 "Invalid Permissions" (fleetRefused).
//
// A page is called with { fleetId, fleet, base, rest, fresh }: `fleet` is the fleet.get
// data, `base` is "#/fleets/<id>", `rest` is the path after the tab's own segment, and
// `fresh()` turns false once the user has navigated away (check it after every await).
// Each tab's page module loads the first time the tab is opened.
const FLEET_TABS = [
  ['stations', 'Stations', 'server', () => import('./pages/stations.js')],
  ['customization', 'Customization', 'palette', () => import('./pages/customization.js')],
  ['players', 'Players', 'account', () => import('./pages/players.js')],
  ['roles', 'Roles', 'key', () => import('./pages/roles.js')],
  ['events', 'Events', 'trophy', () => import('./pages/events.js')],
  ['server-events', 'Server Events', 'text-long', () => import('./pages/server-events.js')],
  ['moderation', 'Moderation', 'account-alert', () => import('./pages/moderation.js')],
  ['admin-settings', 'Admin Settings', 'security', () => import('./pages/admin-settings.js')],
];
// Pages the official site does not have, offered by role presets (presets.js).
const DESK_TABS = [
  ['mod-desk', 'Mod desk', 'shield-lock-outline', () => import('./pages/mod-desk.js')],
  ['event-desk', 'Event desk', 'stadium', () => import('./pages/event-desk.js')],
];
const ALL_TABS = [...FLEET_TABS, ...DESK_TABS];
const findTab = (slug) => ALL_TABS.find(([s]) => s === slug);

// The tabs the current preset offers, in its order, under its names (the Custom preset can rename).
function offeredTabs() {
  const { tabs, labels } = currentPreset();
  return (tabs ? tabs.map(findTab).filter(Boolean) : FLEET_TABS)
    .map(([slug, label, ...more]) => [slug, labels?.[slug] ?? label, ...more]);
}

let keys = [];
let keySignature = '';
let fleet = null; // { id, data } for the fleet being viewed
let renderId = 0;

// `hidden` is the set from fleetRefused, or null until the answers are in. Until then no tab
// shows, so tabs the key cannot use never flash up; once answered, only allowed tabs show.
function renderTabs(base, current, name, hidden) {
  $('tabs').replaceChildren(
    h('a', { class: 'tab', href: '#/', 'aria-label': 'All fleets', title: 'All fleets' }, icon('home')),
    tab(base, !current, h('span', { class: 'eyebrow', text: 'Fleet' }), h('span', { class: 'gradient', text: name ?? '…' })),
    ...offeredTabs().filter(([slug]) => hidden && !hidden.has(slug))
      .map(([slug, label, glyph]) => tab(`${base}/${slug}`, current === slug, icon(glyph), label)),
  );
  $('tabs').hidden = false;
}

async function fleetView(id, current, rest, fresh) {
  if (!current && findTab(currentPreset().landing)) current = currentPreset().landing; // a preset may open fleets on its desk
  const base = `#/fleets/${encodeURIComponent(id)}`;
  let hidden = null;
  const drawTabs = () => renderTabs(base, current, fleet?.id === id ? fleet.data?.fleet_name : null, hidden);
  drawTabs();
  fleetRefused(id).then((set) => {
    hidden = set;
    if (fresh()) drawTabs();
  });
  if (fleet?.id !== id) {
    show(loadingBar('Loading fleet'));
    try {
      const data = await api('fleet.get', { fleetId: id });
      if (!fresh()) return;
      fleet = { id, data: data ?? {} };
    } catch (err) {
      if (fresh()) show(failure(err));
      return;
    }
    drawTabs();
  }
  const load = current ? findTab(current)?.[3] : null;
  if (current && !load) return show(failure('There is no such page.'));
  try {
    const page = load ? (await load()).default : overview;
    if (!fresh()) return;
    await page({ fleetId: id, fleet: fleet.data, base, rest, fresh });
  } catch (err) {
    if (fresh()) show(failure(err));
  }
}

// Routes follow the official dashboard's paths, after the "#".
function route() {
  const ticket = ++renderId;
  const fresh = () => ticket === renderId; // false once a newer navigation has started
  const decode = (part) => { try { return decodeURIComponent(part); } catch { return part; } }; // a malformed link stays as typed
  const [, section, id, current, ...rest] = location.hash.replace(/^#/, '').split('/').map(decode);
  subtabs();
  if (!keys.length) {
    $('tabs').hidden = true;
    return $('page').replaceChildren(
      h('div', { class: 'container landing' },
        h('h1', { class: 'h1' }, h('span', { class: 'gradient cool', text: 'Station Dashboard' })),
        h('h4', { class: 'h4', text: 'Please ' },
          h('button', { class: 'btn btn-sm ghost-primary', type: 'button', text: 'Add an API key', onclick: manageKeys }))));
  }
  if (section === 'fleets' && id) {
    const tab = document.documentElement.hasAttribute('data-classic-home')
      && DESK_TABS.some(([slug]) => slug === current) ? undefined : current;
    return fleetView(id, tab, rest.filter(Boolean), fresh);
  }
  $('tabs').hidden = true;
  return home({ fresh });
}

function option(value, label, selected) {
  const node = h('option', { value, text: label });
  node.selected = !!selected;
  return node;
}

async function loadKeys() {
  keys = await invoke('credentials_list');
  const select = $('credential');
  const wanted = select.value || prefs.get('credential');
  select.replaceChildren(...keys.map((key) => option(key.id, key.label, key.id === wanted)));
  select.parentElement.hidden = keys.length < 2;
  const signature = keys.map((key) => key.id).join(',');
  const changed = signature !== keySignature;
  keySignature = signature;
  return changed;
}

function refresh() {
  fleet = null;
  forgetAnswers();
  route();
}

async function start() {
  const [settings] = await Promise.all([invoke('settings_get'), loadKeys(), loadMethods()]);
  appSettings.additionalOptions = !!settings.additionalOptions;
  route();
}

// The official dashboard, API keys, the UI switch and the additional options live in the
// app's own settings window, outside any UI pack.
$('settings').addEventListener('click', () => invoke('settings_open').catch((err) => show(failure(err))));
$('preset').replaceChildren(...Object.entries(PRESETS).map(([id, preset]) => option(id, preset.label, id === presetId())));
$('preset-edit').hidden = presetId() !== 'custom';
// The Custom preset starts from the tabs on offer when it is first edited.
const editCustom = () => customPresetDialog(ALL_TABS,
  { tabs: offeredTabs().map(([slug]) => slug), landing: currentPreset().landing }, () => {
    prefs.set('preset', 'custom');
    $('preset').value = 'custom';
    $('preset-edit').hidden = false;
    route();
  });
$('preset').addEventListener('change', (event) => {
  if (event.target.value === 'custom' && prefs.get('customPreset') === null) {
    event.target.value = presetId(); // stays on the old preset until the dialog is saved
    return editCustom();
  }
  prefs.set('preset', event.target.value);
  $('preset-edit').hidden = event.target.value !== 'custom';
  route();
});
$('preset-edit').addEventListener('click', editCustom);
$('credential').addEventListener('change', (event) => {
  prefs.set('credential', event.target.value);
  resetHome();
  refresh();
});
window.addEventListener('hashchange', route);
window.addEventListener('classic:rerender', route);
window.addEventListener('classic:refresh', refresh);
// Keys are added and removed in another window, so look again when this one is focused.
window.addEventListener('focus', async () => {
  try {
    if (await loadKeys()) refresh();
  } catch (err) {
    show(failure(err));
  }
});

start().catch((err) => show(failure(err)));
