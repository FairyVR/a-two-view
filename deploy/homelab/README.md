# A-Two-View on the Chromebook

## Local browser

Run from the project root with stable Rust and no desktop dependencies.

```sh
cargo run --locked -p a2view-web
```

Open <http://127.0.0.1:8766>. For live data, set `A2VIEW_KEY_FILE` to the absolute path of a private file containing a scoped Orion Drift API key. Restart after rotating the key. The local listener trusts processes on the same machine. To try the unmodified packs with fixtures, use the project’s preview tool.

## Private Tailscale deployment

The Compose stack uses host networking so the web process can listen on Chromebook loopback. It requires a configured Tailscale HTTPS origin, an allowed user login and a readable API key file. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve#identity-headers) supplies that login and removes incoming identity headers. This setup trusts local processes on the Chromebook. Keep the listener on loopback and route this origin through Serve.

1. On the Chromebook, check `tailscale serve status` and `ss -ltn`. This deployment uses local port 8766 and a separate Serve HTTPS port 8444. Preserve the existing Vaultwarden mapping on 8443.
2. Make the source checkout available on the host. Copy `compose.yaml` and `.env.example` to `~/homelab/a-two-view/`. Copy the example to `.env` and set the absolute source path, the exact Serve HTTPS origin and login, and the UID and GID that own the key file.
3. In that stack directory, create `orion.secret` with mode 600 using a private editor. Put only the scoped API key on one line. Keep the key outside the source checkout.
4. Run `docker compose config --quiet` and `docker compose up --build -d`. The build uses one Cargo job to limit memory pressure. Run `docker compose ps` and inspect startup output.
5. Set up the separate Serve listener.

   ```sh
   tailscale serve --bg --https=8444 http://127.0.0.1:8766
   tailscale serve status
   ```

6. Open the configured HTTPS origin on a device signed in as the allowed user. Check a real fleet lookup, then open a tool pack and read its data. Test 403 from a different tailnet account if available. Create a Homepage tile only after the URL works.

For Homepage, add the following group or the tile under an existing group in `~/homelab/homepage/config/services.yaml`. Substitute the same origin used in the stack's `.env`.

```yaml
- Orion Drift:
    - A-Two-View:
        href: https://your-host.your-tailnet.ts.net:8444
        description: Fleets, stations, and players
```

Open the tile from Homepage to verify navigation. Homepage health probes lack the user's Serve identity, so omit a monitor on this tile.

To roll back, remove the Homepage tile, run `tailscale serve --https=8444 off` and stop this stack with `docker compose down`. Preserve the protected key file if you plan to redeploy. Updating the source and rebuilding the Compose image updates the web app. Classic’s **Settings** shows whether Additional options is enabled. To show the protected fleet and station operations, set `A2VIEW_ADDITIONAL_OPTIONS=true` in the stack’s `.env` and run `docker compose up -d` to recreate the service.

## Update an existing deployment

Build from the merged `main` revision. Update the checkout configured by
`A2VIEW_SOURCE_DIR`, or unpack a Git archive of that revision if the build context is
a source snapshot. Run Compose from the stack directory so it keeps using the
existing `.env` and `orion.secret`. The update does not require changing the
Tailscale Serve mapping.

```sh
docker compose config --quiet
docker compose build a-two-view
docker compose up -d --no-build a-two-view
docker compose ps
docker compose logs --tail=20 a-two-view
```

The running container serves traffic during the build. Compose recreates it at
the `up` step. Keep the previous image tagged until the new release is checked.
If the new container fails, retag the previous image as `a-two-view-web:local`
and run the same `up -d --no-build` command.

## Load behavior and checks

Classic shows a loading indicator while it starts. It fetches the main modules
early, loads section styles and the custom preset editor on demand, and fetches
a fleet's details alongside its selected page assets. On the fleet list, the
pager becomes usable when the list arrives and authorized rows appear as their
permission checks finish. The Classic icon is sized for the header and favicon.

The web server negotiates gzip for eligible static responses, including HTML,
scripts, styles and the endpoint registry. Static assets and the registry can
be stored in the browser's private cache. The server checks access before
returning a `304 Not Modified` for a matching ETag. HTML and live API responses
use `Cache-Control: no-store`. The endpoint registry describes how to call
Orion Drift and contains no credentials or live fleet data.

After deployment, open Classic from the allowed tailnet account, wait for the
fleet list, and open a fleet and station. In browser developer tools, `bridge.js`,
`classic/main.js`, and `registry.json` should show gzip on a fresh request. A
normal repeat visit can reuse static assets after validation. Use a fresh profile
or the developer tools' cache toggle when checking a cold load. On a slow run,
check whether static requests or `/api/invoke` calls occupy the timeline.
`/api/invoke` includes the server's wait for live Orion Drift data. You can
bookmark `/classic/index.html` to skip the redirect from `/`.
