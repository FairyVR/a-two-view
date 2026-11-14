// Regression test for the config editor's redraws: typing into a gamemode override that was not
// set redraws the editor on the first character, and the box must keep focus and caret.
// Runs on plain node (node --test ui/tests/*.test.mjs) with a DOM stub just big enough for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const NO_SELECTION = new Set(['number', 'checkbox']); // as in browsers: selectionStart is null

class Node {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.attributes = {};
    this.listeners = {};
    this.dataset = {};
    this.className = '';
    this.textContent = '';
    this._value = '';
    this.selectionStart = null;
    this.selectionEnd = null;
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(value);
  }
  get type() { return this.attributes.type ?? 'text'; }
  get value() { return this._value; }
  set value(text) {
    this._value = String(text);
    if (!NO_SELECTION.has(this.type)) this.selectionStart = this.selectionEnd = this._value.length;
  }
  setSelectionRange(start, end) {
    if (NO_SELECTION.has(this.type)) throw new Error('InvalidStateError');
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  dispatch(type) { for (const fn of this.listeners[type] ?? []) fn({ target: this, type }); }
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node !== 'object') continue; // text is not needed here
      node.parent?.children.splice(node.parent.children.indexOf(node), 1);
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  *walk() { for (const child of this.children) { yield child; yield* child.walk(); } }
  querySelector(selector) {
    const [, name, value] = selector.match(/^\[([\w-]+)="((?:[^"\\]|\\.)*)"\]$/) ?? [];
    assert.ok(name, `stub querySelector only handles [attr="value"], got ${selector}`);
    const wanted = value.replace(/\\(.)/g, '$1');
    for (const node of this.walk()) if (node.attributes[name] === wanted) return node;
    return null;
  }
  focus() { focused = this; }
  get connected() { let node = this; while (node.parent) node = node.parent; return node === document.body; }
}

let focused = null;
const document = {
  body: new Node('body'),
  createElement: (tag) => new Node(tag),
  // A removed element loses focus to the body, as in a browser.
  get activeElement() { return focused?.connected ? focused : document.body; },
};
Object.assign(globalThis, {
  document,
  window: { __TAURI__: { core: { invoke: async () => [] } }, addEventListener() {}, dispatchEvent() {} },
  CSS: { escape: (text) => text.replace(/["\\]/g, '\\$&') },
});

const { configEditor } = await import('../classic/pages/config-editor.js');

// Types into whatever has focus, at its caret, one input event per character.
function type(text) {
  for (const char of text) {
    const box = document.activeElement;
    assert.notEqual(box, document.body, `focus lost before typing "${char}"`);
    const at = box.selectionStart ?? box.value.length;
    const end = box.selectionEnd ?? at;
    box._value = box.value.slice(0, at) + char + box.value.slice(end);
    if (box.selectionStart != null) box.selectionStart = box.selectionEnd = at + 1;
    box.dispatch('input');
  }
}

async function openGamemode() {
  let staged = {};
  const editor = configEditor({
    type: 'station',
    load: async () => ({}),
    save: async () => {},
    remove: async () => {},
    netvars: async () => ({ loadedGamemodes: { ctf: { modulestate: { defaultconfig: { label: 'abc', score: 5 } } } } }),
    fresh: () => true,
    onchange: (config) => { staged = config; },
  });
  document.body.replaceChildren(editor);
  await new Promise((resolve) => setTimeout(resolve, 0)); // let reload() finish
  editor.querySelector('[data-focus="mode:ctf"]').dispatch('click');
  return { editor, staged: () => staged };
}
const key = (name) => `loadedgamemodes.ctf.modulestate.dashboardconfigoverrides.${name}`;

test('typing into an unset text override keeps focus, caret and every character', async () => {
  const { editor, staged } = await openGamemode();
  const box = editor.querySelector(`[data-focus="override:${key('label')}"]`);
  assert.equal(box.value, 'abc'); // the default, shown until overridden
  box.focus();
  box.setSelectionRange(1, 1); // caret mid-word, to check it is not sent to the end
  type('XYZ');
  const now = document.activeElement;
  assert.notEqual(now, box, 'the first character redraws the row');
  assert.equal(now.dataset.focus, `override:${key('label')}`);
  assert.equal(now.value, 'aXYZbc');
  assert.equal(now.selectionStart, 4);
  assert.equal(staged()[key('label')], 'aXYZbc');
});

test('typing into an unset number override keeps focus and every digit', async () => {
  const { editor, staged } = await openGamemode();
  editor.querySelector(`[data-focus="override:${key('score')}"]`).focus();
  type('12');
  assert.equal(document.activeElement.dataset.focus, `override:${key('score')}`);
  assert.equal(staged()[key('score')], 512);
});
