(() => {
  const packs = {
    classic: 'Fleet dashboard',
    stationcontrol: 'Station controls',
    modbench: 'Moderation',
    roster: 'People and roles',
    bulktools: 'Bulk operations',
    fleetsetup: 'Fleet setup',
    pocket: 'Pocket controls',
    wallboard: 'Live wallboard',
    explorer: 'Endpoint explorer',
  };
  const current = location.pathname.split('/')[1];
  const packUrl = (id) => Object.hasOwn(packs, id) ? `/${id}/index.html` : '/';
  async function request(command, args, signal) {
    const response = await fetch('/api/invoke', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'X-A2View-Request': '1' },
      body: JSON.stringify({ command, args }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw data?.error ?? `Request failed (HTTP ${response.status}).`;
    return data;
  }
  async function invoke(command, args, signal) {
    switch (command) {
      case 'settings_get': return { ...(await request('web_settings')), uiPack: current };
      case 'ui_packs_list': return Object.entries(packs).map(([id, name]) => ({ id, name, description: '', contract: 1 }));
      case 'settings_update': location.assign(packUrl(args?.patch?.uiPack)); return;
      case 'settings_open': location.assign(args?.section === 'data' ? '/?data=1' : '/?tools=1'); return;
      case 'credentials_manage': location.assign('/?setup=1'); return;
      case 'dashboard_open': window.open('https://dashboard.oriondrift.net', '_blank', 'noopener,noreferrer'); return;
      default: return request(command, args, signal);
    }
  }
  window.__TAURI__ = { core: { invoke } };
})();
