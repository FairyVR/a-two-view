# Your data in A-Two-View

In the desktop app, A-Two-View stores data on your computer. The desktop app describes this in
**Settings > Your data**, with the real folder paths and sizes on your machine.

## Kept on your computer

| What | Where | Why |
| --- | --- | --- |
| Your API keys | Your system keyring (service `a2view`): Secret Service on Linux, Keychain on macOS, Credential Manager on Windows | To sign requests to Orion Drift. The interface never sees a key; only the app reads it. |
| Key names and app settings | `credentials.json` and `settings.json` in the app's config folder (Linux: `~/.config/io.github.fairyvr.a2view/`) | So the app remembers your keys' names, your interface and the additional-options switch. No key is in these files. |
| Interface preferences, which sections each key could open, and ban reason templates | The app's web storage (Linux: `~/.local/share/io.github.fairyvr.a2view/`) | Switches, the chosen key, the chosen fleet (in Fleet Setup, the From and To fleets), the open tab, the chosen preset and your Custom preset (which tabs, their order and names, and the page a fleet opens on). Section checks are kept for an hour so the app opens faster; Refresh forgets them. Ban templates (a name, reason text and suggested length, per fleet) are the ones you save in Mod Bench; Mod Bench and classic's ban dialog offer them. They stay until you delete them: **Clear all** in Mod Bench's template editor, or **Forget saved preferences** in Settings > Your data. They are sent nowhere until you use one in a ban. |
| Bulk Tools templates and its revert snapshot | The same web storage folder | Templates you save (setting names and values). Before each apply, a copy of the target stations' own settings, with the station names, the fleet's id and name and the time, so one click can put them back. Only the latest snapshot is kept. **Clear saved** in Bulk Tools, or **Forget saved preferences** in Settings > Your data, removes both. |
| The official dashboard window's sign-in and cached pages | The same web storage folder | That window works like a browser tab. |
| Fleet logos and recent API answers | Memory only, until the app closes | Answers are reused for a minute so pages open faster. Never written to disk. |

## Sent over the internet

- **api.oriondrift.net**, Orion Drift's API: every request, signed with your key. It is the
  only place your key is ever sent. The address is fixed in the app; an interface cannot
  change it.
- **Fleet logo addresses**: when a fleet has a logo, the app downloads that image from the
  address the fleet set (https only, images only). Your key and your data never go with it,
  but like any download, the image host sees your IP address and when the image was fetched.
- **The official dashboard window**, only when you open it: it is a normal web page
  (dashboard.oriondrift.net), so it also loads whatever that site loads (its icons, its
  sign-in provider and so on). A-Two-View does not control that page.

Nothing else is contacted by the app itself. Interfaces (UI packs) cannot reach the network at all: the app's content
security policy blocks it, and they ask the app for everything.

## Worth knowing

- What you save to a fleet (config, roles, bans, events) is stored on Orion Drift's servers
  and seen by other people there: other admins, players in game, and, for a public fleet's
  config, anyone with an API key (Orion Drift's API lets any key read public fleets'
  configs). That is the same as saving it from the official dashboard.
- To remove everything: delete your keys in **Settings > API keys** (this removes them from
  the keyring), then delete the two folders above.

## Self-hosted web app

The Chromebook runs the optional web server. It reads the Orion Drift key from a file
supplied by the operator and uses it only for requests to the fixed Orion Drift API.
The browser receives a credential label and API answers. Use a scoped key since the
authorized browser can perform reads and writes the key permits. Fleet logos are fetched
by the server from allowed HTTPS image hosts without the API key.

Tailscale Serve forwards the signed-in user's login to the service for access control.
The browser stores pack preferences, saved templates, and the latest bulk revert
snapshot for this origin. Clear the site's browser storage to remove them. The browser
can also cache static interface assets such as scripts, styles and icons. The server
checks access before allowing the browser to reuse them. HTML and live API responses
are sent with a no-store policy. The service
keeps the active key and logo cache in memory and has no database or analytics.
