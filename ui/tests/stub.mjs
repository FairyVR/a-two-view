// Minimal browser globals so pack modules can be imported under plain Node. Import this
// first: ES modules evaluate their imports in order, so these exist before lib.js/core.js run.
// Tests swap `calls.answer` to decide what each `invoke` returns.
export const calls = { log: [], answer: async () => ({ ok: true, status: 200, data: null }) };
const storage = new Map();
const credential = { value: '', addEventListener() {}, removeEventListener() {} };

globalThis.window = {
  __TAURI__: { core: { invoke: (name, args) => { calls.log.push([name, args]); return calls.answer(name, args); } } },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
};
const element = () => ({ className: '', textContent: '', append() {}, remove() {}, setAttribute() {}, addEventListener() {} });
globalThis.document = {
  getElementById: (id) => (id === 'credential' ? credential : null),
  createElement: element,
  body: element(),
  hidden: false,
  addEventListener() {},
};
globalThis.location = { pathname: '/modbench/index.html', hash: '' };
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  clear: () => storage.clear(),
};

export const reset = () => { calls.log.length = 0; storage.clear(); credential.value = ''; };
