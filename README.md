<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/logo-dark.svg">
    <img src="branding/logo.svg" alt="Fridge Notes" height="110">
  </picture>
</h1>

An easy way to share notes on your homelab. No security, no users.

## Running it

The image is `ghcr.io/tanby-dynamics/fridge-notes`, for amd64 and arm64. Release tags are published as `X.Y.Z`, `X.Y`, `X` and `latest`, and the main branch as `edge`. Save this as `docker-compose.yml` and run `docker compose up -d`, then open `http://<host>:3000`:

```yaml
services:
  fridge-notes:
    image: ghcr.io/tanby-dynamics/fridge-notes:latest
    restart: unless-stopped
    init: true
    stop_grace_period: 15s
    ports:
      - "3000:3000"
    volumes:
      - fridge-notes-data:/data

volumes:
  fridge-notes-data:
```

The container runs as uid/gid 1000, so if you bind-mount a host directory at `/data` instead of the named volume, `chown 1000:1000` it first, or set `user:` to the directory's owner.

Settings are environment variables: `PORT` (default `3000`), `DATA_DIR` (default `/data`), `MAX_UPLOAD_MB` (default `1024`) and `LOG_LEVEL` (default `info`). Logs are JSON lines on stdout, one per request, so `docker compose logs` shows them.

## Development

Needs Node 22 or later. `npm install` or `npm ci` at the root installs every workspace (`shared`, `server`, `web`, `e2e`) and builds `shared`, the pure functions that the server and the web client both import, such as Link extraction. After changing `shared`, rebuild it with `npm run build -w shared`. No C++ build tools are needed: `tools/node-gyp-prebuilt` makes npm use better-sqlite3's prebuilt binary instead of compiling it, so keep `install-links=true` in `.npmrc` and run npm from the root.

- `npm run dev:server` and `npm run dev:web` run the API on port 3000 and the Vite dev server, which proxies `/api` to it. Set `DATA_DIR` to somewhere writable, such as `DATA_DIR=.data`.
- `npm run build` then `npm start` runs the built app as one process.
- `npm test` runs every test seam: `npm run test:api` (the HTTP API, in process), `npm run test:text` (Link extraction in `shared` and the note-text conversion module) and `npm run test:e2e` (Playwright against the built app; run `npx -w e2e playwright install chromium` once first).
- After adding or changing a migration, run `npm run schema:snapshot` and commit `server/test/schema.snapshot.sql`. `npm run test:api` fails while the migrated schema differs from it.
- `npm run image:build` builds the image as `fridge-notes:local`. With Docker, `IMAGE=fridge-notes:local npm run test:container` checks it: it runs the compose example above, a read-only `DATA_DIR` and `docker stop`. To run the Playwright suite against a running image, set `E2E_BASE_URL` (for example `http://127.0.0.1:3000`) and start the container on an empty data volume.
