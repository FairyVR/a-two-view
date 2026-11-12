import { h, dialog, parseTime } from '../lib.js';

export const button = (text, onclick, kind = 'filled-surface') =>
  h('button', { type: 'button', class: `btn ${kind}`, text, onclick });
export const field = (text, input) => h('label', { class: 'field' }, text, input);
export const cell = value => h('td', { text: value ?? '' });
export const active = ban => !ban.revoked && (!ban.expiration || parseTime(ban.expiration) > Date.now());
export function badge(ban) {
  const state = ban.revoked ? ['mod-revoked', 'Revoked'] : active(ban) ? ['ok', 'Active'] : ['bad', 'Expired'];
  return h('span', { class: `chip ${state[0]}`, text: state[1] });
}
export const table = (headings, body) => h('div', { class: 'mod-table' }, h('table', { class: 'table interactive' },
  h('thead', {}, h('tr', {}, headings.map(text => h('th', { text })))), body));
export const detailRow = (label, value) => h('tr', {}, h('th', { scope: 'row', text: label }),
  typeof value === 'object' && value !== null ? h('td', {}, value) : cell(value));

// Dialog requests belong to this route and credential, and must not update a later view.
export function modal(title, build) {
  const route = location.hash;
  const credential = document.getElementById('credential').value;
  let node;
  const fresh = () => !!node?.open && route === location.hash &&
    credential === document.getElementById('credential').value;
  node = dialog(title, close => build(close, fresh));
  const close = () => node.close();
  window.addEventListener('hashchange', close);
  window.addEventListener('classic:rerender', close);
  window.addEventListener('classic:refresh', close);
  document.getElementById('credential').addEventListener('change', close);
  node.addEventListener('close', () => {
    window.removeEventListener('hashchange', close);
    window.removeEventListener('classic:rerender', close);
    window.removeEventListener('classic:refresh', close);
    document.getElementById('credential').removeEventListener('change', close);
  });
  return node;
}
