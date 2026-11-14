# Goals

What the app is for, from the original brief (2026-11-11):

1. **Fast access to the A2 dashboard.** Open the app and be looking at fleets and stations
   sooner than the website loads.
2. **Every API endpoint available in the app**, driven by the registry ([[Endpoints]]).
3. **Way more customizability** than fleetview.
4. **Designs taken from the official A2 dashboard** ([[Dashboard Reference]]).
5. **Classic mode**: an option to use the app just like the normal A2 dashboard, for people
   who don't want anything custom.
6. Written in Rust.

## Customizability: ideas, not commitments

Pick from these before building any of them.

- Themes as user-editable files of the tokens in [[Theme Tokens]]
- Reorder, hide and rename navigation items
- A home screen made of widgets the user arranges
- Saved API calls and multi-step macros (e.g. "apply this config to every station")
- Rebindable keyboard shortcuts and a command palette
- User registry overlay: add or override endpoints without a new release

## Not goals

- Getting around permissions. The server stays the authority on what a key can do.
