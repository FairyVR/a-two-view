const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

// Destructive actions need a second click. (window.confirm is not available in every
// platform's webview, so it cannot be relied on here.)
function confirmed(button, idleLabel, armedLabel) {
  if (button.dataset.armed) {
    delete button.dataset.armed;
    button.textContent = idleLabel;
    return true;
  }
  button.dataset.armed = '1';
  button.textContent = armedLabel;
  setTimeout(() => {
    if (!button.dataset.armed) return;
    delete button.dataset.armed;
    button.textContent = idleLabel;
  }, 5000);
  return false;
}

function setStatus(text, bad) {
  $('status').textContent = text;
  $('status').className = bad ? 'bad' : '';
}

async function refresh() {
  const keys = await invoke('credentials_list');
  const items = keys.map((key) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = key.label;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove key ${key.label}`);
    remove.addEventListener('click', async () => {
      if (!confirmed(remove, 'Remove', 'Click again to remove')) return;
      try {
        await invoke('credential_remove', { id: key.id });
        setStatus(`Removed "${key.label}".`);
        await refresh();
      } catch (err) {
        setStatus(String(err), true);
      }
    });
    item.append(name, remove);
    return item;
  });
  if (!items.length) {
    const none = document.createElement('li');
    none.textContent = 'No keys stored yet.';
    items.push(none);
  }
  $('keys').replaceChildren(...items);
}

$('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const added = await invoke('credential_add', { label: $('label').value, key: $('key').value });
    $('add').reset();
    setStatus(`Saved "${added.label}".`);
    await refresh();
  } catch (err) {
    setStatus(String(err), true);
  }
});

refresh().catch((err) => setStatus(String(err), true));
