<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/logo-dark.svg">
    <img src="branding/logo.svg" alt="Fridge Notes" height="110">
  </picture>
</h1>

An easy way to share notes on your homelab. No security, no users.

## Development

Needs Node 22 or later. `npm install` or `npm ci` at the root installs every workspace (`shared`, `server`, `web`, `e2e`) and builds `shared`, the pure functions that the server and the web client both import, such as Link extraction. After changing `shared`, rebuild it with `npm run build -w shared`. No C++ build tools are needed: `tools/node-gyp-prebuilt` makes npm use better-sqlite3's prebuilt binary instead of compiling it, so keep `install-links=true` in `.npmrc` and run npm from the root.

- `npm run dev:server` and `npm run dev:web` run the API on port 3000 and the Vite dev server, which proxies `/api` to it. Set `DATA_DIR` to somewhere writable, such as `DATA_DIR=.data`.
- `npm run build` then `npm start` runs the built app as one process.
- `npm test` runs every test seam: `npm run test:api` (the HTTP API, in process), `npm run test:text` (Link extraction in `shared` and the note-text conversion module) and `npm run test:e2e` (Playwright against the built app; run `npx -w e2e playwright install chromium` once first).
- After adding or changing a migration, run `npm run schema:snapshot` and commit `server/test/schema.snapshot.sql`. `npm run test:api` fails while the migrated schema differs from it.
