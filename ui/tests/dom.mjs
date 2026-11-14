// A small fake DOM, enough to run a pack's main.js under Node and click through it. Import it
// before the pack (after stub.mjs, which it builds on), then `await import('../<pack>/main.js')`.
import { calls } from './stub.mjs';

class El {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), children: [], attrs: {}, dataset: {}, listeners: {}, text: '', className: '', value: '', parent: null });
  }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.text = String(value); this.children = []; }
  append(...nodes) {
    for (const node of nodes) {
      const child = node instanceof El ? node : Object.assign(new El('#text'), { text: String(node) });
      child.parent = this;
      this.children.push(child);
    }
  }
  replaceChildren(...nodes) { this.children = []; this.text = ''; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this); }
  setAttribute(key, value) {
    this.attrs[key] = String(value);
    if (key.startsWith('data-')) this.dataset[key.slice(5)] = String(value);
    if (key === 'hidden' || key === 'disabled') this[key] = true;
  }
  getAttribute(key) { return this.attrs[key] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  // Runs the listeners and resolves when the async ones finish.
  dispatch(type) {
    const event = { type, target: this, preventDefault() {} };
    return Promise.all([...(this.listeners[type] ?? []), this[`on${type}`]].filter(Boolean).map((fn) => fn(event)));
  }
  click() { return this.disabled ? Promise.resolve() : this.dispatch('click'); }
  focus() {}
  showModal() {}
  close() { this.dispatch('close'); }
  // Every node under this one (itself included) that `test` accepts.
  findAll(test) { return [...(test(this) ? [this] : []), ...this.children.flatMap((child) => child.findAll(test))]; }
  find(test) { return this.findAll(test)[0]; }
}

// shortcut: getElementById makes any id it is asked for, since the pack's index.html is not loaded;
// load the real HTML if a test ever needs a missing element to be null.
const byId = new Map();
globalThis.document = {
  getElementById: (id) => byId.get(id) ?? byId.set(id, new El('div')).get(id),
  createElement: (tag) => new El(tag),
  body: new El('body'),
  hidden: false,
  addEventListener() {},
};
// Toasts remove themselves on a timer; don't let those keep the test process alive.
const setTimer = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms) => setTimer(fn, ms).unref();

// Lets every pending promise settle (the fake invoke answers without timers).
export const settle = () => new Promise((resolve) => setImmediate(resolve));
export const $ = (id) => document.getElementById(id);
export const button = (root, text) => root.find((node) => node.tagName === 'BUTTON' && node.textContent === text);
// Answers the open confirm dialog with its action button.
export async function confirm(label) {
  const dialog = document.body.findAll((node) => node.tagName === 'DIALOG').at(-1);
  await button(dialog, label).click();
  await settle();
}
// The endpoint calls made so far, as [endpointId, params, credentialId].
export const sent = () => calls.log.filter(([name]) => name === 'endpoint_call').map(([, a]) => [a.endpointId, a.params, a.credentialId]);
