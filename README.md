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

Settings are environment variables: `PORT` (default `3000`), `DATA_DIR` (default `/data`), `MAX_UPLOAD_MB` (default `1024`) and `LOG_LEVEL` (default `info`). (`CHROMIUM_PATH` and `TEST_CLOCK` are for development and tests only; see Development.) Logs are JSON lines on stdout, one per request, so `docker compose logs` shows them.

## Backing up

Everything, Attachments included, is in one SQLite database, `fridge-notes.db`, in the data directory. A backup needs free disk roughly equal to the size of that database, which can be large because Attachments live in it.

The commands here assume a second volume for backups at `/backups`, a host directory owned by uid 1000 (`mkdir backups && sudo chown 1000:1000 backups`), and are run from the directory holding `docker-compose.yml`:

```yaml
    volumes:
      - fridge-notes-data:/data
      - ./backups:/backups
```

**Offline, the simple way.** Stop the container, copy the whole data directory, then start it again:

```sh
docker compose stop fridge-notes
docker compose run --rm --no-deps fridge-notes cp -a /data /backups/fridge-notes-$(date +%F)
docker compose start fridge-notes
```

With a bind mount at `/data`, copying the host directory while the container is stopped does the same.

**Online, without stopping it.** `backup.js` in the image writes a consistent, compacted copy of the database with SQLite's `VACUUM INTO` while Notes are still being saved:

```sh
docker exec fridge-notes node backup.js /backups/fridge-notes-2026-01-31.db
```

Here `fridge-notes` is the container's name; with the compose example, `docker compose exec fridge-notes node backup.js …` finds the container by its service name instead. It writes one file and does nothing else: it never overwrites a file that exists, and it doesn't rotate or delete old backups. It exits non-zero with a message on stderr if it can't write the target. To run it nightly from the host's crontab, keeping two weeks (`%` must be escaped in crontab):

```sh
0 3 * * * cd /srv/fridge-notes && docker compose exec -T fridge-notes node backup.js /backups/fridge-notes-$(date +\%F).db && find backups -name 'fridge-notes-*.db' -mtime +14 -delete
```

**From the app.** Anyone using the app can download a Backup: open the app menu, choose Backup/Restore, then "Download backup". It saves `fridge-notes-YYYY-MM-DD.zip`, holding `notes.json` (every Note, Archived notes included, with its Title, text, times, Attachment details, and whether it's archived or pinned) and each Attachment's original bytes as its own file under `attachments/`. Display variants are left out; they're made again on Restore. It's read from one snapshot while Notes are still being saved, and streamed, so the server needs no extra disk or memory for it. Unlike `backup.js`, it doesn't depend on the schema version, but it's a copy of the Notes, not of the database: use `backup.js` or an offline copy for a full server backup.

> [!WARNING]
> Don't copy only `fridge-notes.db` out of a running container. Recent saves can still be in `fridge-notes.db-wal`, so the copy can lose writes or be inconsistent. Stop the container first, or use `backup.js`.

> [!NOTE]
> The `fridge-notes.pre-v<N>.db` file that appears in the data directory after an upgrade is not a backup. It's the database as it was just before its last schema migration, kept so you can go back to the previous image. It sits on the same disk as the database, and the next upgrade replaces it.

## Restoring

1. Stop the container: `docker compose stop fridge-notes`.
2. In the data directory, delete `fridge-notes.db-wal` and `fridge-notes.db-shm` if they're there. They belong to the database being replaced, and SQLite would apply them to the restored one.
3. Replace `fridge-notes.db` with the backup, keeping the name `fridge-notes.db` and ownership by uid 1000.
4. Start it again: `docker compose start fridge-notes`.

With the compose example and a backup in `./backups`, steps 2 and 3 are one command, run in the image with the container's own volumes and user:

```sh
docker compose run --rm --no-deps fridge-notes sh -c \
  'rm -f /data/fridge-notes.db-wal /data/fridge-notes.db-shm && cp /backups/fridge-notes-2026-01-31.db /data/fridge-notes.db'
```

For an offline backup of the whole data directory, put the copied directory's contents back instead, with `cp -a /backups/fridge-notes-2026-01-31/. /data/` in place of the `cp` above.

**From the app.** A Backup downloaded from the app is restored from the app too, on this server or another, while it keeps running: open the app menu, choose Backup/Restore, pick the `.zip`, choose what happens to "Notes that match", and choose "Restore". A backed-up Note matches (is a Duplicate of) a Note already there when both have the same Title, ignoring letter case and spaces at either end, or both are untitled and were created at the same moment. Backed-up Notes keep their creation and last-saved times, so a Restore changes the Latest edited note only if a restored Note really was saved more recently. They come back pinned or archived as they were, though a Note in a Backup made before Pinned notes comes back unpinned. There are four modes:

- **Keep existing** (selected each time the dialog opens): every backed-up Note that isn't a Duplicate is added; the Duplicates are skipped, and the Notes already there stay as they are.
- **Replace if newer**: as Keep existing, but where the backed-up Note was saved more recently than the matching Note, it replaces that Note in place: its Title, text, archived state, pin and Attachments become the backed-up ones. A tie keeps the Note already there.
- **Keep both**: every backed-up Note is added alongside the Notes already there, so a Note that's in both appears twice.
- **Replace everything**: deletes every Note in the app, Archived notes included, with its Attachments, and leaves only the backed-up ones. It asks first, saying how many Notes will be deleted, and offers "Download a backup first".

The dialog ends with how many backed-up Notes were added, replaced and skipped. A Restore applies completely or not at all: a damaged file, a Backup from a newer version of fridge-notes or a failure partway (a full disk, say) changes no Note. Other Devices can keep saving while it runs. Sending the Backup to the server isn't limited by `MAX_UPLOAD_MB`, but a Restore needs free disk of about twice the Backup's size in the data directory: the zip is kept there as a temporary file (`restore-*.zip.tmp`, deleted when the Restore ends, or at the next start if the server stopped partway) while its Attachments are copied into the database.

**Restoring a pre-migration copy.** A database is upgraded as soon as a newer image starts, and an older image refuses to open it, exiting with this as the `msg` of its last log line (with `restart: unless-stopped`, it keeps restarting until you stop it):

```
startup failed: database is at schema version N, this build knows up to M: run a newer image, or restore the pre-migration copy
```

To go back, set `image:` to the previous tag (say `ghcr.io/tanby-dynamics/fridge-notes:1.2`), then restore `fridge-notes.pre-v<N>.db` from the data directory as `fridge-notes.db` with the steps above, using `cp /data/fridge-notes.pre-v<N>.db /data/fridge-notes.db`. Anything saved since the upgrade is lost. A backup taken by a newer image needs that image, or a newer one, in the same way.

## Behind a reverse proxy

Serving fridge-notes over HTTPS is recommended. On a phone or computer with the same Note open in more than one tab, typing that hasn't been saved yet is shared out between the tabs safely only over HTTPS (or `localhost`). Over plain `http://`, a tab the browser has put to sleep in the background can't speak up for its unsaved typing, so that typing can end up saved twice. A reverse proxy is the easy way to get HTTPS: Caddy, below, sets it up by itself for a real domain name, or with `tls internal` for a name that only exists on your network.

Each upload is one streamed multipart request of up to `MAX_UPLOAD_MB` (1 GiB by default), and a Restore sends the whole Backup as one request with no size limit, since a Backup holds every Attachment. So the proxy has to allow bodies of any size, pass them through without buffering them, and wait for slow uploads and for a Restore to finish after its upload.

nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    client_max_body_size 0;  # no limit: a Restore sends the whole Backup
    proxy_request_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

Caddy needs nothing extra, since it doesn't limit or buffer request bodies by default:

```
notes.home.example {
    reverse_proxy 127.0.0.1:3000
}
```

Anything else: allow request bodies at least as large as your biggest Backup (or turn the limit off), don't buffer them, and allow requests that run for an hour.

## Development

Needs Node 22 or later. `npm install` or `npm ci` at the root installs every workspace (`shared`, `server`, `web`, `e2e`) and builds `shared`, which both the server and the web client import: the contract between them (the HTTP API's wire types and the print renderer's) and the pure rules for a Note's text, such as Link extraction. After changing `shared`, rebuild it with `npm run build -w shared`. No C++ build tools are needed: `tools/node-gyp-prebuilt` makes npm use better-sqlite3's prebuilt binary instead of compiling it, so keep `install-links=true` in `.npmrc` and run npm from the root.

- `npm run dev` runs the server and the web client together, and stops both if either exits. To run them separately, `npm run dev:server` and `npm run dev:web` run the API on port 3000 and the Vite dev server, which proxies `/api` to it. `dev:server` first builds the PDF renderer, and prints PDFs with Playwright's headless shell (installed by `npx -w e2e playwright install chromium`) unless `CHROMIUM_PATH` is set; rerun it, or `npm run build:pdf -w web`, after changing the components a PDF prints. Set `DATA_DIR` to somewhere writable, such as `DATA_DIR=.data`.
- `npm run build` then `npm start` runs the built app as one process.
- `npm test` runs every test seam: `npm run test:api` (the HTTP API, in process), `npm run test:text` (Link extraction in `shared` and the note-text conversion module) and `npm run test:e2e` (Playwright against the built app; run `npx -w e2e playwright install chromium` once first).
- PDF export prints with Chromium. The image has Debian's `chromium-headless-shell` at `/usr/bin/chromium-headless-shell`; anywhere else, set `CHROMIUM_PATH` to a Chromium or headless-shell binary, such as Playwright's (`npx -w e2e playwright install chromium`). `CHROMIUM_PATH` is a development and test setting only, not one to set on the image. The API tests that need it are skipped, with a message, when there's none; the E2E server uses Playwright's own. `npm run build` also builds the print renderer, `web/dist-pdf/render.js`, which the server loads.
- `TEST_CLOCK=1`, also a development and test setting only, serves `POST /api/test/clock` with `{ "advanceMs": … }`, which moves the server's clock on, so tests can try rules that wait minutes or days, such as when a Version is kept. The API tests turn it on where they need it, and the E2E server (and CI's image run) always has it; an E2E test that needs it skips itself against a server without it.
- After adding or changing a migration, run `npm run schema:snapshot` and commit `server/test/schema.snapshot.sql`. `npm run test:api` fails while the migrated schema differs from it.
- The website, <https://fridgenotes.tanbydynamics.co>, is in `site/`, with its own image and workflow: see `site/README.md`. Its install example is a copy of the compose example above, and CI fails if they differ. After changing the UI, `npm run screenshots -w e2e` (after `npm run build`) retakes its screenshots.
- `npm run image:build` builds the image as `fridge-notes:local`. With Docker, `IMAGE=fridge-notes:local npm run test:container` checks it: it runs the compose example above, a read-only `DATA_DIR`, `docker stop` and a real PDF export (`npm run test:container:pdf -w e2e` runs only the export; add `PLATFORM=linux/arm64` for an arm64 image). To run the Playwright suite against a running image, set `E2E_BASE_URL` (for example `http://127.0.0.1:3000`) and start the container on an empty data volume.

## Licence

fridge-notes is under the MIT licence (`LICENSE`). The app bundles the [Fredoka](https://fonts.google.com/specimen/Fredoka) font (through `@fontsource/fredoka`), which is under the SIL Open Font License 1.1. Its licence text is `web/public/fonts/Fredoka-OFL.txt`, which the build copies into the app, so a running copy serves it at `/fonts/Fredoka-OFL.txt`.
