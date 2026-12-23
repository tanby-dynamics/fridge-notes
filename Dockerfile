# syntax=docker/dockerfile:1
# fridge-notes: one container, the server serving the built web app.
# Node 26 is the current LTS line.
ARG NODE_IMAGE=node:26-trixie-slim

# ---- build: install everything, build shared, web and server ----
# Runs on the build machine's own platform: the built JS is the same for every
# architecture, so a multi-arch build emulates only the runtime stage.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
# Manifests first, so dependency layers cache across source changes.
# tools/ holds the node-gyp shim that npm ci needs (see .npmrc). shared/ comes
# whole: npm ci builds it to shared/dist through its prepare script.
COPY package.json package-lock.json .npmrc ./
COPY tools ./tools
COPY shared ./shared
COPY server/package.json server/
COPY web/package.json web/
COPY e2e/package.json e2e/
RUN npm ci --no-audit --no-fund
COPY server ./server
COPY web ./web
RUN npm run build

# ---- runtime: production dependencies of the server only ----
FROM ${NODE_IMAGE} AS runtime
# The release version, logged at startup. CI passes the tag version, or "edge".
ARG VERSION
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data
# PDF export (ADR 0002): Debian's Chromium headless shell, which puppeteer-core
# drives, built for amd64 and arm64 alike. The slim base has almost no fonts:
# Noto covers accented text and emoji (Fredoka, the UI's font, comes inlined
# in the print renderer). Debian ships Chromium as security updates, so the
# version isn't pinned; CI's export smoke tests check every image it builds.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium-headless-shell fonts-noto-core fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
COPY e2e/package.json e2e/
# No scripts: shared's prepare needs TypeScript (its built dist is copied in
# below), and better-sqlite3 loads the prebuilt binary it ships. The node-gyp
# shim in tools/ is a root dev dependency, needed only to install, so it's
# neither copied nor installed here.
RUN npm ci --omit=dev --workspace server --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force \
 && if [ -n "$VERSION" ]; then \
      node -e "const f='server/package.json',fs=require('fs'),p=JSON.parse(fs.readFileSync(f));p.version=process.argv[1];fs.writeFileSync(f,JSON.stringify(p,null,2)+'\n')" "$VERSION"; \
    fi \
 && mkdir -p /data && chown node:node /data
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/web/dist ./web/dist
# The print renderer: the UI's components, built for Node, that PDF export loads.
COPY --from=build /app/web/dist-pdf ./web/dist-pdf
# The online backup command: docker exec <container> node backup.js /backups/<name>.db
COPY backup.js ./

# The image's own node user, by number so runtimes can check it isn't root.
USER 1000:1000
EXPOSE 3000
# start-interval makes the first check quick; after that it's every 30 s.
HEALTHCHECK --interval=30s --start-period=30s --start-interval=2s --timeout=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/dist/main.js"]
