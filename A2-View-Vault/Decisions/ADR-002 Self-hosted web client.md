# ADR-002 Self-hosted web client

- Date 2026-12-01
- Status implemented on the web branch

The browser root is a small search page. The task packs remain reachable through its
Tools list and use a same-origin invocation bridge. Tauri and the web service share the
fixed Orion Drift API client and guarded endpoint policy. The web runtime has one
operator-configured key, reads it from a private file, and limits private deployment
to one verified Tailscale Serve login. Desktop still uses the OS keyring.

Deployment and verification are in the repository's `deploy/homelab/README.md`.
