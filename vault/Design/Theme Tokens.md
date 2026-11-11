# Theme Tokens

fleetview themes are 13 colour tokens. Keeping a theme this small is what makes
user-made themes practical: a theme is one small file.

| token | used for | fleetview `dark` |
| --- | --- | --- |
| `bg` | window background | `#0b0f17` |
| `bg-elev` | cards, sidebar | `#121826` |
| `bg-elev-2` | inputs, hover, nested cards | `#182034` |
| `border` | strong borders | `#24304a` |
| `border-soft` | dividers | `#1b2437` |
| `text` | body text | `#e6ecf7` |
| `text-dim` | secondary text | `#93a2c0` |
| `text-faint` | placeholders, disabled | `#61708f` |
| `accent` | primary actions, selection | `#b465f5` |
| `accent-2` | accent hover / pressed | `#9a35ec` |
| `good` | online, success | `#46d19a` |
| `warn` | warnings | `#f5c451` |
| `bad` | errors, bans, offline | `#f2678b` |

fleetview ships six themes: `dark`, `midnight`, `nebula`, `aurora`, `light`, `solar`. Their
values are in fleetview's `src/renderer/src/index.css`.

## To decide

- [ ] The "Classic" theme: fill these tokens from the official dashboard ([[Dashboard Reference]])
- [ ] Non-colour tokens worth exposing: font, font size, corner radius, density
