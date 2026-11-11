# Theme Tokens

## The official dashboard's theme (`a2-theme`)

Read from the dashboard's public stylesheet on 2026-11-11. It is a Skeleton UI v2 theme,
used in dark mode only. This is what the `classic` pack uses (`ui/classic/style.css`).

| Role | 500 shade | Used for |
| --- | --- | --- |
| primary | `rgb(130 233 255)` cyan | buttons, links, selected tab, toggles, row hover |
| secondary | `rgb(109 69 186)` purple | gradient end, a few buttons |
| tertiary | `rgb(246 201 119)` gold | "Unban", "Revoked" badge |
| success | `rgb(132 204 22)` green | online, active |
| warning | `rgb(234 179 8)` yellow | online but hidden |
| error | `rgb(209 29 33)` red | offline, ban, delete |
| surface | `rgb(48 52 59)` grey | every background and border |

Other shades in use:

| Token | Value | Used for |
| --- | --- | --- |
| `surface-900` | `rgb(24 25 29)` | page background |
| `surface-800` | `rgb(29 31 35)` | app bar, cards, table body |
| `surface-700` | `rgb(36 39 44)` | table head, inputs |
| `surface-500` | `rgb(48 52 59)` | borders, neutral buttons |
| `surface-400` | `rgb(110 113 118)` | hover tint (20%), muted text |
| `primary-700` / `-400` / `-300` | `rgb(98 175 191)` / `rgb(168 240 255)` / `rgb(205 246 255)` | heading gradients |

| Non-colour token | Value |
| --- | --- |
| Font (text and headings) | `Inter`, then the system UI font. Inter is not bundled by the site |
| Text colour | white |
| Corner radius | 4px for everything |
| Border width | 1px |
| `.h1` / `.h2` / `.h3` / `.h4` | 1.875rem / 1.5rem / 1.25rem / 1.125rem |
| Button | padding 9px 1.25rem; small: 0.375rem 0.75rem at 0.875rem; large: 0.75rem 1.75rem at 1.125rem |
| Table | head cells 1rem padding, bold; body cells 1rem 0.75rem at 0.875rem; even rows `surface-500` at 5% |

Button styles: **ghost** = the colour at 20% as background plus a 1px inset ring of the
colour; **filled** = solid colour; **gradient-primary-secondary** = primary → secondary,
black text.

## fleetview's token set

fleetview used 13 semantic tokens (`bg`, `bg-elev`, `bg-elev-2`, `border`, `border-soft`,
`text`, `text-dim`, `text-faint`, `accent`, `accent-2`, `good`, `warn`, `bad`) and shipped
six themes built from them. Its values are in fleetview's `src/renderer/src/index.css`.
The owner did not like fleetview's look, so these are a reference for the idea (a theme as
one small file), not for the colours.

## To decide

- [ ] Whether packs should share one token file, or each pack owns its colours as now
- [ ] Whether to bundle the Inter font so `classic` matches on machines without it
