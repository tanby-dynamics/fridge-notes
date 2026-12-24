# syntax=docker/dockerfile:1
# The Fridge Notes website (fridgenotes.tanbydynamics.co): static files served
# by unprivileged nginx on port 8080. Build from the repo root, so the brand
# assets come from branding/ rather than a copy:
#   docker build -f site/Dockerfile -t fridge-notes-site:local .
# site/Dockerfile.dockerignore, not the root .dockerignore, decides the context.
FROM nginxinc/nginx-unprivileged:stable-alpine

LABEL org.opencontainers.image.title="fridge-notes-site" \
      org.opencontainers.image.description="The Fridge Notes website" \
      org.opencontainers.image.source="https://github.com/tanby-dynamics/fridge-notes" \
      org.opencontainers.image.url="https://fridgenotes.tanbydynamics.co" \
      org.opencontainers.image.licenses="MIT"

COPY site/nginx.conf /etc/nginx/conf.d/default.conf
COPY site/index.html site/style.css /usr/share/nginx/html/
COPY site/fonts /usr/share/nginx/html/fonts
COPY site/screenshots /usr/share/nginx/html/screenshots
COPY branding/logo.svg branding/logo-dark.svg branding/favicon.svg branding/favicon.ico branding/apple-touch-icon.png \
     /usr/share/nginx/html/branding/

EXPOSE 8080
HEALTHCHECK --interval=30s --start-period=10s --start-interval=1s --timeout=5s --retries=3 \
  CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/"]
