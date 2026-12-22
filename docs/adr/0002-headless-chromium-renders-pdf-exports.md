# Headless Chromium renders PDF exports

PDF export runs on the server, and the PDF should look like the Note does in the app. So the server renders the UI's own React components with `renderToStaticMarkup`, inlines the compiled Tailwind CSS, and prints the page with Chromium in its headless-shell form (Debian's `chromium-headless-shell` package, on amd64 and arm64), driven by `puppeteer-core`. The web and the PDF share one layout, and Links stay clickable. The cost is about 560 MB more image and about 340 MiB peak memory per export, which is a lot for a notes app.

## Considered Options

- **Typst CLI:** a static binary of about 50 MB with exports in about 0.14 s, but the PDF layout would be a second layout, kept in step with the UI by hand. This is the fallback if Chromium proves unworkable, for example on a Raspberry Pi.
- **Playwright with `--only-shell`:** the same engine with a heavier toolchain.
- **`@sparticuz/chromium`, Alpine Chromium, WeasyPrint, `@react-pdf/renderer`:** ruled out. The npm package is x64-only; Alpine means musl, which Playwright doesn't support; Debian's WeasyPrint can't be relied on with Tailwind v4 CSS; and `@react-pdf/renderer` adds hyphens inside URLs.

## Consequences

- The browser is launched on the first export and closed after about 60 s idle, so it uses no memory when nobody is exporting. Exports run one at a time.
- The image must ship fonts: the UI's font plus `fonts-noto-core` and `fonts-noto-color-emoji`, because the slim base has almost none.
- CI runs an export smoke test on the arm64 image, because Chromium on arm64 hasn't been measured.
