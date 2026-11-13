# Your data in A-Two-View

Everything A-Two-View keeps stays on your computer. There is no A-Two-View server, no
account, no analytics and no tracking. The app shows the same account of this in
**Settings > Your data**, with the real folder paths and sizes on your machine.

## Kept on your computer

| What | Where | Why |
| --- | --- | --- |
| Your API keys | Your system keyring (service `a2view`): Secret Service on Linux, Keychain on macOS, Credential Manager on Windows | To sign requests to Orion Drift. The interface never sees a key; only the app reads it. |
| Key names and app settings | `credentials.json` and `settings.json` in the app's config folder (Linux: `~/.config/io.github.fairyvr.a2view/`) | So the app remembers your keys' names, your interface and the additional-options switch. No key is in these files. |
| Interface preferences, and which sections each key could open | The app's web storage (Linux: `~/.local/share/io.github.fairyvr.a2view/`) | Switches and the chosen key. Section checks are kept for an hour so the app opens faster; Refresh forgets them. |
| The official dashboard window's sign-in and cached pages | The same web storage folder | That window works like a browser tab. |
| Fleet logos and recent API answers | Memory only, until the app closes | Answers are reused for a minute so pages open faster. Never written to disk. |

## Sent over the internet

- **api.oriondrift.net**, Orion Drift's API: every request, signed with your key. It is the
  only place your key is ever sent. The address is fixed in the app; an interface cannot
  change it.
- **Fleet logo addresses**: when a fleet has a logo, the app downloads that image from the
  address the fleet set (https only, images only). No key and no data of yours go with it.
- **dashboard.oriondrift.net**: only when you open the official dashboard window.

Nothing else. Interfaces (UI packs) cannot reach the network at all: the app's content
security policy blocks it, and they ask the app for everything.

## Worth knowing

- What you save to a fleet (config, roles, bans, events) is stored on Orion Drift's
  servers, exactly as when you use the official dashboard.
- Orion Drift's API lets any API key read the config of public fleets. That is Orion Drift's
  rule, not something A-Two-View adds.
- To remove everything: delete your keys in **Settings > API keys** (this removes them from
  the keyring), then delete the two folders above.
