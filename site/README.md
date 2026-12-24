# The Fridge Notes website

The one-page site at <https://fridgenotes.tanbydynamics.co>: plain HTML and CSS, with no build step, served by unprivileged nginx on port 8080 in the image `ghcr.io/tanby-dynamics/fridge-notes-site`. The `Site` workflow (`.github/workflows/site.yml`) builds and tests it on every pull request, and on every push to main publishes it for amd64 and arm64 as `latest` and `sha-<short>`.

## What's where

- `index.html` and `style.css`: the page. The brand assets come from `branding/` at the repo root, which the image copies to `/branding/`. Nothing is copied into `site/`.
- `fonts/`: Fredoka 600 (latin), from `@fontsource/fredoka`, with its licence, `Fredoka-OFL.txt`.
- `screenshots/`: the app on a phone and a desktop, in light and dark, plus `social-card.png` for link previews. They are made by `e2e/screenshots/capture.mjs`, not by hand.
- `nginx.conf`: caching (HTML `no-cache`, everything else an hour), gzip, and security headers.
- `Dockerfile` and `Dockerfile.dockerignore`: build from the repo root, as `docker build -f site/Dockerfile .`. BuildKit uses the Dockerfile's own ignore file in place of the root `.dockerignore`, which excludes `branding/`.
- `check-compose.mjs`: fails if the page's docker compose example differs from the README's. The README is its home, since `npm run test:container` checks it there. Change it there, then copy it into `index.html`.
- `smoke-test.mjs`: starts the image read-only and checks the page, every local file it refers to, and the headers.

## Changing it

Open `index.html` through the image, since its paths are absolute:

```sh
docker build -f site/Dockerfile -t fridge-notes-site:local .
docker run --rm -p 8080:8080 fridge-notes-site:local
IMAGE=fridge-notes-site:local node site/smoke-test.mjs
node site/check-compose.mjs
```

After a change to the app's UI, retake the screenshots and commit them:

```sh
npm run build && npm run screenshots -w e2e
```

## Running it on the server

The package is private, so the server pulls it with `docker login ghcr.io`, using a token with `read:packages`. Run it with compose:

```yaml
services:
  fridge-notes-site:
    image: ghcr.io/tanby-dynamics/fridge-notes-site:latest
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /tmp
    ports:
      - "3130:8080"
```

Then point the Cloudflare tunnel's public hostname `fridgenotes.tanbydynamics.co` at `http://localhost:3130`. To update, run `docker compose pull && docker compose up -d`.
