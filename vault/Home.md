# A-Two-View

Rust desktop client for the Orion Drift (A2) fleet dashboard. Successor to
[fleetview](https://github.com/FairyVR/fleetview) (Electron), aiming for faster access and far
more customizability.

## Map

- **Product**: [[Goals]] · [[Feature Parity]]
- **API**: [[API Discovery]] · [[Endpoints]] (generated)
- **Design**: [[Dashboard Reference]] · [[Theme Tokens]] · [[UI Packs]]
- **Decisions**: [[ADR-001 UI stack]]
- **Dev Log**: daily notes (the calendar icon, or `Ctrl+P` → "Open today's daily note")

## Rules for this vault

- **No API keys here, ever.** The vault is committed to git.
- [[Endpoints]] is generated from `crates/core/endpoints.json`. Change the JSON, not the note.
- Date every API finding. The API changes and old notes go stale.
