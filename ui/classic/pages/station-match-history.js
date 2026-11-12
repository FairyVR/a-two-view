// "/fleets/:id/stations/:stationId/match-history" (official node 38). There is no match
// route: like the official page, this reads the station's "gamemode_stopped" server events.
import { api, failure, h, icon, list, loadingBar, show } from '../lib.js';
import { parseEventData, when } from './server-events.js';

const COUNT = 200;
const DEVICES = {
  'Oculus|Quest|Qualcomm Technologies, Inc KONA': 'Quest 2',
  'Oculus|Quest|eureka': 'Quest 3',
  'Oculus|Quest|panther': 'Quest 3S',
};
const minutes = (seconds) => `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(0)}s`;
const text = (value) => String(value ?? '');
// The worst value in a column is highlighted; bold and a title keep it from being colour-only.
const mark = (value, worst) => h('span', { class: worst ? 'st-worst' : null, title: worst ? 'Worst in this match' : null, text: value });
const table = (heads, rows) => h('div', { class: 'st-scroll' }, h('table', { class: 'table' },
  h('thead', {}, h('tr', {}, heads.map((head) => h('th', { text: head })))), h('tbody', {}, rows)));

function playerStats(players) {
  const worst = (pick, choose = Math.max) => {
    const top = choose(...players.map(pick));
    return (player) => pick(player) === top;
  };
  const fps = worst((p) => p.client_fps ?? 0, Math.min);
  const mi = worst((p) => p.missed_input_pct ?? 0);
  const lossIn = worst((p) => p.net?.packet_loss_in_pct ?? 0);
  const lossOut = worst((p) => p.net?.packet_loss_out_pct ?? 0);
  const bandIn = worst((p) => p.net?.bandwidth_in_kbps ?? 0);
  const bandOut = worst((p) => p.net?.bandwidth_out_kbps ?? 0);
  const jitter = worst((p) => p.net?.jitter_ms ?? 0);
  const copied = h('span', { role: 'status' });
  const copy = () => navigator.clipboard.writeText(players.map((p) => text(p.name)).join('\n')).then(() => {
    copied.textContent = 'Copied Player Names';
    setTimeout(() => { copied.textContent = ''; }, 1000);
  }, (err) => { copied.textContent = String(err); });
  return [
    h('div', { class: 'st-actions st-start' }, h('h4', { class: 'h4', text: 'Player Stats' }),
      h('button', { class: 'btn btn-sm ghost-primary', type: 'button', onclick: copy }, icon('content-copy'), 'Copy Player Names'), copied),
    table(['Player', 'OS Version', 'Device Type', 'Client FPS', 'MI', 'Packet Loss In/Out %', 'Bandwidth In/Out (Kbps)', 'Jitter',
      'Duration'],
      players.map((p) => h('tr', {},
        h('td', { text: text(p.name) }),
        h('td', { text: text(p.os_version) }),
        h('td', { text: DEVICES[p.device_type] ?? text(p.device_type) }),
        h('td', {}, mark(Number(p.client_fps ?? 0).toPrecision(5), fps(p))),
        h('td', {}, mark(`${(Number(p.missed_input_pct ?? 0) * 100).toLocaleString()}%`, mi(p))),
        h('td', {}, mark(`${Number(p.net?.packet_loss_in_pct ?? 0).toPrecision(2)}%`, lossIn(p)), ' / ',
          mark(`${Number(p.net?.packet_loss_out_pct ?? 0).toPrecision(2)}%`, lossOut(p))),
        h('td', {}, mark(text(p.net?.bandwidth_in_kbps), bandIn(p)), ' / ', mark(text(p.net?.bandwidth_out_kbps), bandOut(p))),
        h('td', {}, mark(`${text(p.net?.jitter_ms)} ms`, jitter(p))),
        h('td', { text: minutes(Number(p.duration_s ?? 0)) })))),
  ];
}

function match({ timestamp, data }) {
  const stats = data.server_stats;
  const players = Array.isArray(data.players) ? data.players.filter((p) => p && typeof p === 'object') : null;
  return h('article', { class: 'card st-match' },
    h('div', { class: 'st-actions st-between' },
      h('div', {},
        h('h3', { class: 'h3' }, h('span', { class: 'st-accent', text: text(data.slot_id) }), ` - ${when(timestamp)}`),
        h('p', {}, 'Reason for Stop: ', h('code', { text: text(data.event_trigger) })),
        // Mirrors the official formula as read, including the division by 1000.
        stats && h('p', { text: `Duration: ${minutes((stats.frames_total ?? 0) / (stats.fps ?? 1) / 1000)}` })),
      h('div', { text: `Scores: ${text(data.scores?.[0])} - ${text(data.scores?.[1])}` })),
    players && playerStats(players),
    stats && [
      h('h4', { class: 'h4', text: 'Server Stats' }),
      table(['Total Frames', 'Frames Skipped', 'Slow Frames', 'Slow Frame Avg ms', 'Slow Frame Max ms', 'FPS'], h('tr', {},
        h('td', { text: text(stats.frames_total?.toLocaleString()) }),
        h('td', { text: text(stats.frames_skipped?.toLocaleString()) }),
        h('td', { text: text(stats.slow_frame_count?.toLocaleString()) }),
        h('td', { text: `${text(stats.slow_frame_avg_ms)} ms` }),
        h('td', { text: `${text(stats.slow_frame_max_ms)} ms` }),
        h('td', { text: Number(stats.fps ?? 0).toPrecision(5) }))),
    ],
    h('hr', { class: 'st-hr' }),
    h('details', {}, h('summary', { text: 'Full JSON' }), h('pre', { tabindex: '0', text: JSON.stringify(data, null, 2) })));
}

export default async function matchHistory({ stationId, fresh }) {
  const top = [
    h('h1', { class: 'h1 st-center', text: 'Match History' }),
    h('div', { class: 'st-intro' },
      h('p', {}, h('span', { class: 'st-accent', text: String(COUNT) }), ' most recent matches in this station.'),
      h('p', { text: 'Worst values in each column are highlighted' })),
  ];
  show(...top, loadingBar('Loading matches'));
  try {
    const data = await api('events.station', { stationId, event_type: 'gamemode_stopped', page_size: COUNT });
    if (!fresh()) return;
    const matches = list(data?.items).map((item) => {
      const parsed = parseEventData(item.event_data);
      return { timestamp: item.timestamp, data: parsed && typeof parsed === 'object' ? parsed : {} };
    });
    show(...top, h('div', { class: 'st-matches' }, matches.map(match)));
  } catch (err) {
    if (fresh()) show(...top, failure(err));
  }
}
