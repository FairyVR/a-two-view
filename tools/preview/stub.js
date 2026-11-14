// Stand-in for the app's commands, used only by tools/preview/preview.py.
// It follows the contract in ui/README.md. Nothing here ships in the app.
(() => {
  const data = fetch('/__preview/data.json').then((res) => res.json());
  const pack = location.pathname.split('/')[1];
  const log = [];

  // Writes and mistakes are listed at the bottom of the page, so they show in a screenshot.
  function note(text) {
    log.push(text);
    let box = document.getElementById('preview-log');
    if (!box) {
      box = document.createElement('pre');
      box.id = 'preview-log';
      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;margin:0;padding:6px 10px;max-height:30vh;overflow:auto;background:#000c;color:#9f9;font:12px monospace;white-space:pre-wrap;border-radius:0';
      document.body.append(box);
    }
    box.textContent = log.join('\n');
  }

  async function endpointCall({ endpointId, params, body }) {
    const { registry, fixtures } = await data;
    const endpoint = registry.find((entry) => entry.id === endpointId);
    if (!endpoint) throw `unknown endpoint "${endpointId}"`;
    const given = params ?? {};
    for (const param of endpoint.params ?? []) {
      if (param.required && !(param.name in given)) throw `${endpointId}: missing required param "${param.name}"`;
    }
    for (const [name, value] of Object.entries(given)) {
      if (value !== null && typeof value === 'object') throw `param "${name}" must be text, a number or a boolean`;
      // The app drops params the registry does not list, without saying so.
      if (!(endpoint.params ?? []).some((param) => param.name === name)) note(`MISTAKE ${endpointId}: param "${name}" is not in the registry and would be dropped`);
    }
    // A key like "events.station?event_type=netvars" answers only calls with those params.
    const specific = Object.keys(fixtures).find((key) => key.startsWith(`${endpointId}?`) &&
      [...new URLSearchParams(key.slice(endpointId.length + 1))].every(([name, value]) => String(given[name]) === value));
    const fixture = fixtures[specific ?? endpointId];
    if (endpoint.method !== 'GET') note(`${endpoint.method} ${endpointId} ${JSON.stringify(given)} ${body === undefined || body === null ? '' : JSON.stringify(body)}`);
    // ?deny=roles.list,events.fleet makes those endpoints refuse, to see what a weaker key sees.
    if ((new URLSearchParams(location.search).get('deny') ?? '').split(',').includes(endpointId)) {
      return { ok: false, status: 401, data: { error_name: 'Invalid Permissions', detail: 'Preview: denied by ?deny' }, durationMs: 1 };
    }
    if (fixture === undefined && endpoint.method === 'GET') {
      return { ok: false, status: 404, data: { detail: `No preview fixture for ${endpointId}` }, durationMs: 1 };
    }
    // A fixture like { "__status": 401, "body": {...} } answers with that error instead.
    if (fixture?.__status) return { ok: false, status: fixture.__status, data: structuredClone(fixture.body ?? null), durationMs: 1 };
    return { ok: true, status: 200, data: structuredClone(fixture ?? { success: true }), durationMs: 1 };
  }

  // Fleet logos: a coloured square drawn from the fleet id, for fleets whose fixture names a logo.
  async function fleetLogo({ fleetId }) {
    const { fixtures } = await data;
    const fleets = [...(fixtures['fleet.list']?.items ?? []), fixtures['fleet.get']].filter(Boolean);
    if (!fleets.some((fleet) => fleet.fleet_id === fleetId && fleet.config?.logo)) return null;
    const hue = [...String(fleetId)].reduce((sum, char) => sum + char.charCodeAt(0), 0) * 47 % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" rx="2" fill="hsl(${hue} 70% 55%)"/></svg>`;
    return `data:image/svg+xml;base64,${btoa(svg)}`;
  }

  const commands = {
    registry_list: async () => (await data).registry,
    endpoint_call: endpointCall,
    fleet_logo: fleetLogo,
    credentials_list: async () => (new URLSearchParams(location.search).has('nokeys') ? [] : [{ id: 'preview', label: 'Preview' }]),
    credentials_manage: async () => note('credentials_manage (opens the key window in the app)'),
    // ?options turns the additional options on, as the app's settings window would.
    settings_get: async () => ({ uiPack: pack, additionalOptions: new URLSearchParams(location.search).has('options') }),
    settings_open: async ({ section } = {}) => note(`settings_open ${section ?? ''} (opens the app settings window in the app)`),
    data_report: async () => ({ configDir: '~/.config/io.github.fairyvr.a2view', configFiles: [{ name: 'credentials.json', bytes: 72 },
      { name: 'settings.json', bytes: 55 }], keys: 1, webDataDir: '~/.local/share/io.github.fairyvr.a2view', webDataBytes: 21500000 }),
    options_set: async ({ additionalOptions }) => { note(`options_set ${additionalOptions} (the settings window only)`); return { additionalOptions }; },
    credential_add: async ({ label }) => { note(`credential_add "${label}" (the key itself is not shown)`); return { id: 'preview-added', label }; },
    credential_remove: async ({ id }) => note(`credential_remove ${id}`),
    settings_update: async ({ patch }) => {
      if (patch?.uiPack) location.href = `/${patch.uiPack}/index.html`;
      return { uiPack: patch?.uiPack ?? pack };
    },
    ui_packs_list: async () => (await data).packs,
    dashboard_open: async () => note('dashboard_open (opens the official site in the app)'),
  };
  // Each page may call only what its window's capability file grants (preview.py reads them):
  // packs run in "main", and ui/_app/keys.html and settings.html are the "keys" and "settings" windows.
  const windowLabel = pack === '_app' ? location.pathname.split('/').pop().replace(/\.html$/, '') : 'main';
  window.__TAURI__ = {
    core: {
      invoke: async (name, args) => {
        const { grants } = await data;
        if (!(grants[windowLabel] ?? []).includes(name) || !Object.hasOwn(commands, name)) throw `${name} is not allowed`;
        return commands[name](args ?? {});
      },
    },
  };

  // For screenshots: ?do=click:<selector>;;type:<selector>=<text>;;… runs the steps in
  // order (each waits up to 2s for its element) and holds the page's load event until they are done, because a
  // headless browser takes its screenshot at load. ?settle holds it without any steps.
  const query = new URLSearchParams(location.search);
  const steps = (query.get('do') ?? '').split(';;').filter(Boolean);
  if (steps.length || query.has('settle')) {
    const hold = document.createElement('script');
    // Each step can take up to 2s finding its element plus 150ms, so hold for the worst case.
    hold.src = `/__preview/wait?${1200 + steps.length * 2300}`;
    document.head.append(hold);
  }
  window.addEventListener('DOMContentLoaded', async () => {
    for (const step of steps) {
      const [verb, rest] = [step.slice(0, step.indexOf(':')), step.slice(step.indexOf(':') + 1)];
      // The text is everything after the LAST "=", so selectors may contain "=".
      const cut = verb === 'type' ? rest.lastIndexOf('=') : rest.length;
      const selector = rest.slice(0, cut);
      try {
        let node = null;
        for (let tries = 0; tries < 20 && !(node = document.querySelector(selector)); tries++) {
          await new Promise((done) => setTimeout(done, 100));
        }
        await new Promise((done) => setTimeout(done, 150));
        if (!node) note(`MISTAKE preview step found nothing for ${selector}`);
        else if (verb === 'type') {
          node.value = rest.slice(cut + 1);
          node.dispatchEvent(new Event('input', { bubbles: true }));
          node.dispatchEvent(new Event('change', { bubbles: true }));
        } else node.click();
      } catch (err) {
        note(`MISTAKE preview step "${step}": ${err}`);
      }
    }
  });
})();
