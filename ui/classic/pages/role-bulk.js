import { api, failure, h } from '../lib.js';
import { button, field } from './player-ui.js';
import { parseNames } from './role-bulk-parse.js';
export { parseNames } from './role-bulk-parse.js';

export function roleBulk({ fleetId, roleId, fresh, members, onDone, onBusy = () => {} }) {
  let names = [];
  let busy = false;
  let stopped = false;
  const added = new Set();
  const results = new Map();
  const input = h('textarea', { class: 'input', rows: 5,
    placeholder: 'Paste names separated by newlines, commas, semicolons or tabs', oninput: () => {
      names = parseNames(input.value); results.clear(); draw();
    } });
  const preview = h('div', { class: 'people-chips' });
  const count = h('p', { role: 'status' });
  const progress = h('p', { role: 'status' });
  const status = h('div');
  const output = h('div', { 'aria-live': 'polite' });
  const known = (name) => added.has(name.toLowerCase()) || members().some((p) =>
    String(p.username).toLowerCase() === name.toLowerCase());
  const pending = () => names.filter((name) => !known(name));
  const send = button('Add 0 players', () => run(pending()));
  const stop = button('Stop', () => { stopped = true; stop.disabled = true; }, 'filled-surface');
  const retry = button('Retry failed', () => run([...results].filter(([, r]) => r.kind === 'Failed').map(([name]) => name)));
  const copy = button('Copy names that were not added', async () => {
    try {
      await navigator.clipboard.writeText(pending().join('\n'));
      if (!fresh()) return;
      status.replaceChildren(h('p', { text: 'Copied.' }));
    } catch (err) {
      if (fresh()) status.replaceChildren(failure(err));
    }
  }, 'filled-surface');
  function draw() {
    input.disabled = busy;
    send.disabled = busy || !pending().length;
    send.textContent = `Add ${pending().length} players`;
    stop.hidden = !busy; stop.disabled = stopped;
    retry.disabled = busy || ![...results.values()].some((r) => r.kind === 'Failed');
    copy.disabled = busy || !pending().length;
    count.textContent = `${names.length} names`;
    preview.replaceChildren(...names.map((name) => {
      const chip = button(`${name}${known(name) ? ' — already in role (skipped)' : ''} ×`, () => {
        names = names.filter((n) => n !== name); results.delete(name); input.value = names.join('\n'); draw();
      }, 'filled-surface');
      chip.disabled = busy; chip.setAttribute('aria-label', `Remove ${name} from pasted names`);
      return chip;
    }));
    output.replaceChildren(...['Added', 'Not found', 'Failed'].map((kind) => {
      const entries = [...results].filter(([, r]) => r.kind === kind);
      return h('section', {}, h('h3', { class: 'h3', text: `${kind} (${entries.length})` }),
        h('ul', {}, ...entries.map(([name, r]) => h('li', {}, h('span', { text: name }),
          r.error && failure(r.error)))));
    }));
  }
  async function run(queue) {
    if (busy || !fresh() || !queue.length) return;
    busy = true; stopped = false; onBusy(true); status.replaceChildren(); draw();
    let completed = 0;
    progress.textContent = `0 / ${queue.length}`;
    for (const username of queue) {
      if (stopped || !fresh()) break;
      if (!known(username)) {
        try {
          const result = await api('roles.assign', { fleetId }, { username, role_id: roleId, expires_hours: 0 });
          if (!fresh()) return;
          if (result?.user_exists === false) results.set(username, { kind: 'Not found' });
          else if (result?.success !== true) throw new Error(result?.message ?? 'Role assignment failed.');
          else { added.add(username.toLowerCase()); results.set(username, { kind: 'Added' }); }
        } catch (err) {
          if (!fresh()) return;
          results.set(username, { kind: 'Failed', error: err });
        }
      }
      progress.textContent = `${++completed} / ${queue.length}`;
      draw();
    }
    if (!fresh()) return;
    progress.textContent += stopped ? ' — stopped' : ' — complete';
    try {
      await onDone();
      if (!fresh()) return;
    } catch (err) {
      if (!fresh()) return;
      status.replaceChildren(failure(err));
    }
    busy = false; onBusy(false); draw();
  }
  draw();
  return h('div', { class: 'form role-bulk' }, field('Bulk Add', input), count, preview,
    h('div', { class: 'toolbar' }, send, stop), progress, status, output,
    h('div', { class: 'toolbar' }, retry, copy));
}
