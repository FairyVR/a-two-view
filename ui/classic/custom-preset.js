// The Custom preset's dialog: which tabs, their order, an optional name for each, and the page
// a fleet opens on. Saved with the other preferences (presets.js). Permission hiding still
// applies on top: a tab whose read was refused stays hidden whatever is picked here.
import { dialog, h } from './lib.js';
import { customPreset, saveCustomPreset } from './presets.js';

// `allTabs` is main.js's [slug, label, …] list; `start` ({ tabs, landing }) is where to begin
// when nothing custom is saved yet. `done()` runs after Save.
export function customPresetDialog(allTabs, start, done) {
  const saved = customPreset();
  const base = saved.tabs ? saved : { ...start, labels: {} };
  const known = (slug) => allTabs.find(([s]) => s === slug);
  const picked = base.tabs.filter(known);
  // One row per tab: the picked ones first, in their order, then the rest.
  const rows = [...picked, ...allTabs.map(([slug]) => slug).filter((slug) => !picked.includes(slug))].map((slug) => ({
    slug,
    label: known(slug)[1],
    on: h('input', { type: 'checkbox', 'aria-label': `Show ${known(slug)[1]}` }),
    name: h('input', { class: 'input', type: 'text', maxlength: '40', placeholder: 'Rename (optional)', 'aria-label': `Name for ${known(slug)[1]}` }),
  }));
  for (const row of rows) {
    row.on.checked = picked.includes(row.slug);
    row.name.value = base.labels?.[row.slug] ?? '';
  }
  const landing = h('select', { class: 'select' });
  const fillLanding = () => {
    const wanted = landing.options.length ? landing.value : base.landing ?? ''; // '' (overview) is a choice too
    landing.replaceChildren(h('option', { value: '', text: 'Fleet overview' }),
      ...rows.filter((row) => row.on.checked).map((row) => h('option', { value: row.slug, text: row.name.value.trim() || row.label })));
    landing.value = [...landing.options].some((option) => option.value === wanted) ? wanted : '';
  };
  const list = h('ol', { class: 'preset-tabs' });
  const draw = (focus) => {
    list.replaceChildren(...rows.map((row, index) => {
      const move = (by, text, arrow) => h('button', { class: 'btn btn-sm filled-surface', type: 'button', 'aria-label': `Move ${row.label} ${text}`, title: `Move ${text}`,
        text: arrow, disabled: index + by < 0 || index + by >= rows.length,
        onclick: () => { rows.splice(index + by, 0, ...rows.splice(index, 1)); draw([row.slug, by]); } });
      const up = move(-1, 'up', '↑');
      const down = move(1, 'down', '↓');
      if (focus?.[0] === row.slug) { // keep the keyboard on the row that moved
        const same = focus[1] < 0 ? up : down;
        queueMicrotask(() => (same.disabled ? (same === up ? down : up) : same).focus());
      }
      return h('li', {}, h('label', { class: 'preset-on' }, row.on, row.label), row.name, up, down);
    }));
    fillLanding();
  };
  for (const row of rows) {
    row.on.addEventListener('change', fillLanding);
    row.name.addEventListener('input', fillLanding);
  }
  draw();
  dialog('Custom preset', (close) => h('form', { class: 'form', onsubmit: (event) => {
    event.preventDefault();
    const tabs = rows.filter((row) => row.on.checked).map((row) => row.slug);
    const labels = Object.fromEntries(rows.filter((row) => row.name.value.trim()).map((row) => [row.slug, row.name.value.trim()]));
    saveCustomPreset({ tabs, landing: landing.value || null, labels });
    close();
    done();
  } },
  h('p', { class: 'status', text: 'Pick the fleet tabs to offer and their order. A tab this key is refused stays hidden. Every page still opens from its link.' }),
  list,
  h('label', { class: 'field' }, 'A fleet opens on', landing),
  h('footer', {}, h('button', { class: 'btn filled-surface', type: 'button', text: 'Cancel', onclick: close }),
    h('button', { class: 'btn ghost-primary', type: 'submit', text: 'Save' }))));
}
