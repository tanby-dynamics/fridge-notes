# Server-side PDF rendering for Note export

Research for GitHub issue #7. Checked on 2026-12-22.

## Question

Which server-side renderer should turn a Note into a PDF? The Note has an optional Title (the creation date shows when there is no Title), plain text, inline Images, File references (attachment name and link) and clickable Links. The renderer runs in a Node.js + TypeScript (Fastify) container. That container ships as a multi-arch Docker image for `linux/amd64` and `linux/arm64`, and homelab users may run it on a Raspberry Pi 4 or 5 with 2-8 GB RAM. The web UI uses React and Tailwind. It is already decided that export runs on the server.

## Answer (TL;DR)

**Use headless Chromium in its `chrome-headless-shell` form, driven by `puppeteer-core`. Install it with Debian's `chromium-headless-shell` apt package on a `node:<lts>-trixie-slim` base.** The server renders the same React components to static HTML (`renderToStaticMarkup`), inlines the compiled Tailwind CSS, and calls `page.pdf()`. That keeps one layout for the web and the PDF. The same `apt-get install` line works on amd64 and arm64, because Debian stable builds the package for both ([packages.debian.org](https://packages.debian.org/trixie/chromium-headless-shell)).

- **Cost.** About 560 MB more image (my amd64 measurement) and about 340 MiB peak container memory per export (my measurement). Launch the browser only when an export is requested, so it uses no memory when idle.
- **Runner-up: the Typst CLI**, if image size or RAM matter more than looking the same as the UI. It is one static ~46-53 MB binary with official `aarch64` builds. In my tests it was ~10x faster than Chromium and used about a third of the memory. The catch is a second layout written in Typst markup, which has to be kept in step with the UI by hand.

Surprises since earlier research on this topic:

- Chrome for Testing now ships `linux-arm64` builds, starting with v153.0.8001.0 ([CfT README](https://github.com/GoogleChromeLabs/chrome-for-testing)).
- Puppeteer can download them: `@puppeteer/browsers` 3.2.0 (2026-08-11) added "allow downloading CfT linux-arm64" ([changelog](https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/browsers/CHANGELOG.md)).
- Playwright uses the CfT build on Linux arm64 since v1.63.0 ([release notes](https://github.com/microsoft/playwright/releases/tag/v1.63.0)).
- So "Chromium doesn't do arm64" no longer rules anything out. The decision now rests on image size, memory and layout reuse.

## Comparison table

Sources and caveats for every cell are in the per-candidate sections. **M** = my measurement (see [Method](#method-for-my-measurements)): amd64, Docker Desktop/WSL2, Intel Core Ultra 9 275HX, median of 3 cold runs, one sample Note (2 A4 pages, a 2400x1600 PNG, 4 links, including one 170-character unbroken URL). Peak memory is the cgroup v2 `memory.peak` of the whole container, which includes Node and the page cache. **E** = estimate.

| Candidate | linux/arm64 (official) | Added to image | Peak mem (M) | Cold export (M) | Clickable links | Long URL wrap (M) | Image to page width | Reuse React/Tailwind |
|---|---|---|---|---|---|---|---|---|
| **puppeteer-core + Debian `chromium-headless-shell`** | Yes, Debian builds arm64 | arm64 package metadata: 213 MB + `chromium-common` 86 MB installed, plus shared libs. M amd64 layer: 561 MB, plus 34 MB `node_modules` | 336 MiB | 1.4 s (launch 0.13 s, render 0.65 s) | Yes (5 annotations) | Yes, with CSS `overflow-wrap:anywhere` | Yes, with CSS `max-width:100%` | **Full**: same components and the same compiled CSS |
| Playwright (`playwright-core`, `--only-shell`) | Yes: Debian 12/13 and Ubuntu, x86-64 or arm64; CfT build on arm64 | M amd64: 700 MB layer (292 MB headless shell + OS deps + 14 MB `node_modules`) | 442 MiB | 1.6 s | Yes | Yes | Yes | Full |
| Playwright Docker image (`mcr.microsoft.com/playwright`) | `*-arm64` tags exist; Ubuntu base | Whole Ubuntu base plus all three browsers (not measured) | as above | as above | Yes | Yes | Yes | Full |
| Puppeteer (full package, bundled CfT) | Yes, since `@puppeteer/browsers` 3.2.0 / CfT 153 | Downloads full CfT Chrome plus headless shell. You still need the OS libraries | not measured (E: as for Debian) | not measured | Yes | Yes | Yes | Full |
| Alpine `chromium-headless-shell` | Yes, aarch64 package in Alpine | aarch64 package metadata (edge): 187 MiB installed, plus 68 dependencies including `gtk4.0` and Mesa | not measured | not measured | Yes | Yes | Yes | Full, but Playwright does not support musl |
| `@sparticuz/chromium` | arm64 only through `-min` and a remote pack. The npm package is x64-only | 76.5 MB npm unpacked (x64). Pack 69.8 MB arm64 / 76.5 MB x64 | README: needs at least 512 MB, recommends 1600 MB | not measured | Yes | Yes | Yes | Full, but built for Lambda, not Docker |
| **Typst CLI (subprocess)** | Yes, official `aarch64-unknown-linux-musl` release asset | M: 48.7 MB arm64 / 55.7 MB amd64 static binary, no OS dependencies | 108 MiB | 0.14 s | Yes (`link`) | Yes, breaks inside the URL with no hyphen | Yes (`width: 100%`) | **None**: a parallel layout in Typst markup |
| typst.ts Node addon (`@myriaddreamin/typst-ts-node-compiler`) | Prebuilt `linux-arm64-gnu` and `-musl` | 48.8 MB (arm64-gnu) / 52.4 MB (x64-gnu) npm unpacked | not measured | not measured | Yes | Yes | Yes | None |
| WeasyPrint (Python subprocess) | Debian `all` package. Depends on Python and Pango, which Debian builds for arm64 | M amd64 layer: 396 MB (Python, Pango, fonts) | 141 MiB | 0.38 s | Yes ("clickable in PDF viewers") | Yes, supports `overflow-wrap` | Yes | Partial: HTML yes. Tailwind v4 targets Chrome 111+ era CSS; flex/grid "simple cases" |
| `@react-pdf/renderer` | Pure JS | M: 27 MB `node_modules` (with React) | 122 MiB | 0.16 s | Yes (`<Link>`) | Wraps, but **adds hyphens inside the URL** | Yes (`width:'100%'`) | Partial: React components, Yoga layout, a subset of Tailwind through `@react-pdf/tailwind` |
| pdfkit | Pure JS | 4.8 MB npm unpacked. M: 12 MB `node_modules` | 66 MiB | 0.06 s | Yes (`link` option) | Yes | Yes (`width`/`fit`) | None: imperative drawing code |
| pdfmake | Pure JS (on top of pdfkit) | 12.1 MB npm unpacked | not measured (E: similar to pdfkit) | not measured | Yes (`link`) | E: same line breaker as pdfkit | Yes (`width`/`fit`) | None: JSON document definition |

## Per-candidate detail

### 1. Headless Chromium: background shared by the Chromium options

- **PDF API and links.** Puppeteer's `page.pdf()` takes `format`, `margin`, `printBackground`, `preferCSSPageSize`, `tagged` (defaults to `true` for an accessible PDF), `outline`, `waitForFonts` and `timeout` ([PDFOptions](https://pptr.dev/api/puppeteer.pdfoptions)). Playwright's `page.pdf()` renders with `print` media and supports A4 and other formats ([Playwright Page.pdf](https://playwright.dev/docs/api/class-page#page-pdf)).
  - Neither doc says anything about hyperlinks. My test PDFs from both had a `/Subtype /Link` annotation with a `/URI` for every link. The long URL produced two annotations because it wrapped onto two lines (**M**).
- **Headless shell vs full Chrome.** "Old headless" now ships separately as `chrome-headless-shell`. It "does not match the behavior of the regular Chrome completely" but is "more performant for automation", and Puppeteer launches it with `headless: 'shell'` ([Puppeteer headless modes](https://pptr.dev/guides/headless-modes)). Rendering a static HTML page to PDF is exactly that kind of job.
- **Layout fidelity.** It is the same engine as the users' browser, so CSS `overflow-wrap:anywhere`, `img{max-width:100%}`, `@page{size:A4;margin:…}`, web fonts and Tailwind all behave as they do on screen.
  - In my renders, the long URL wrapped inside the margins and the 2400 px image was scaled to the text width (**M**).
  - Tailwind v4 "specifically depends on" Chrome 111 / Safari 16.4 / Firefox 128 ([Tailwind compatibility](https://tailwindcss.com/docs/compatibility)). Current Chromium (Debian 156, CfT 159+) meets that, so the UI's compiled CSS can be inlined as is.
- **Keeping the look in step.** Render the same React components that the UI uses, with `react-dom/server` `renderToStaticMarkup`, wrap them in a print shell with an `@page` rule, and inline the built Tailwind CSS. The only PDF-specific code is a few `print:` utilities or one print stylesheet.
- **Security.** Puppeteer warns that "Running without a sandbox is strongly discouraged" and allows `--no-sandbox` only when "you absolutely trust the content" ([troubleshooting](https://pptr.dev/troubleshooting)). Its Docker guide runs Chrome sandboxed with `--cap-add=SYS_ADMIN` and recommends `--init` ([Puppeteer Docker](https://pptr.dev/guides/docker)).
  - Note content is user-supplied but rendered as escaped text. Pass the HTML with `setContent`, turn off JavaScript, and block network requests (inline images as data URLs or serve them from the app). With those in place, the remaining risk is small. Running sandboxed is still the better default where homelab users can grant the capability.
- **`/dev/shm`.** Playwright: "Using `--ipc=host` is recommended when using Chromium. Without it, Chromium can run out of memory and crash" ([Playwright Docker](https://playwright.dev/docs/docker)). My single-Note test ran fine with Docker's default `/dev/shm` (**M**), but `--disable-dev-shm-usage` is a cheap safeguard. That is a common Chromium flag, but none of the official pages I fetched documents it.

#### 1a. puppeteer-core + Debian `chromium-headless-shell` (recommended)

- **arm64.** Debian trixie (stable) ships `chromium-headless-shell` 156.0.8078.159-1~deb13u1 for amd64, arm64, armhf, i386 and ppc64el. Its description says it "provides a headless (no GUI) version of the chromium browser", useful for tasks like generating PDFs ([packages.debian.org](https://packages.debian.org/trixie/chromium-headless-shell)).
- **Sizes from package metadata.**
  - `chromium-headless-shell`: arm64 59,416 kB download, **213,273 kB installed**; amd64 67,765 kB / 230,209 kB.
  - It depends on `chromium-common` ([packages.debian.org](https://packages.debian.org/trixie/chromium-common)): arm64 35,846 kB / **86,213 kB installed**; amd64 30,938 kB / 66,839 kB.
  - For comparison, the full `chromium` package is arm64 77,685 kB / 301,874 kB installed ([packages.debian.org](https://packages.debian.org/trixie/chromium)).
  - The headless shell avoids GTK; its dependency list has no `libgtk-3`, unlike `chromium`.
- **Measured (M, amd64).**
  - Image layer: `apt-get install --no-install-recommends chromium-headless-shell fonts-liberation` adds **561 MB**, including shared libraries. `/usr/lib/chromium` alone is 290 MB. `puppeteer-core@26.3.0` adds 34 MB of `node_modules`.
  - Speed: launch about 0.13 s, first render 0.65 s, warm render 0.61 s, about 1.4 s for the whole cold export.
  - Memory: **peak 336 MiB**.
  - Limited to `--cpus=1 --memory=512m`: 2.0 s, peak 333 MiB.
- **Raspberry Pi (E).** I did not measure on a Pi, and no official source gives Pi numbers. Expect the Chromium export to take a few seconds on a Pi 4, not about 1 s. The ~340 MiB peak should be broadly similar, because it is dominated by the browser processes rather than by CPU speed. Both are unverified estimates.
- **Version coupling.** Debian updates Chromium through security updates (the trixie version is marked "security"), and `puppeteer-core` talks CDP to it. For `page.pdf()` alone, small version skew has not caused problems: Debian 156 vs Puppeteer 26.3 worked in my test (**M**). Pin the apt version, or test after each image rebuild.
- **Why not the full `puppeteer` package?** It downloads Chrome for Testing into `~/.cache/puppeteer` ([configuration](https://pptr.dev/guides/configuration)), and you still need the OS libraries ([system requirements](https://pptr.dev/guides/system-requirements): Debian/Ubuntu "x64 and arm64"). Debian's package brings both in one step and gets security updates.

#### 1b. Playwright

- **arm64.** The system requirements list "Debian 12 / 13, Ubuntu 22.04 / 24.04 / 26.04 (x86-64 or arm64)" ([Playwright intro](https://playwright.dev/docs/intro)). On Linux arm64, v1.63.0 switched to downloading "the Chrome for Testing build of Chromium", described as "the same build used on all other platforms" ([v1.63.0](https://github.com/microsoft/playwright/releases/tag/v1.63.0)). v1.66.0 adds `npx playwright install chrome` on Linux arm64 ([v1.66.0](https://github.com/microsoft/playwright/releases/tag/v1.66.0)).
- **Browser build.** Playwright 1.66.1 pins `chromium-headless-shell` revision 1260 / 161.0.8219.4 ([browsers.json](https://raw.githubusercontent.com/microsoft/playwright/main/packages/playwright-core/browsers.json)). `npx playwright install --with-deps --only-shell` skips the full browser ([Playwright browsers](https://playwright.dev/docs/browsers)).
- **Musl.** "Alpine Linux and other distributions that are based on the musl standard library are not supported" ([Playwright Docker](https://playwright.dev/docs/docker)).
- **Docker image.** `mcr.microsoft.com/playwright:v1.66.0-noble`, plus `-jammy` and `-resolute`, is based on Ubuntu. It "includes the Playwright browsers and browser system dependencies", but not the Playwright package ([Playwright Docker](https://playwright.dev/docs/docker)).
  - The registry lists `*-arm64` tags such as `noble-arm64` ([MCR tag list](https://mcr.microsoft.com/v2/playwright/tags/list)).
  - The image carries all three browsers, so it is a heavy base for one PDF feature.
- **Sizes.** npm: `playwright-core` 1.66.1 is 14.2 MB unpacked ([registry](https://registry.npmjs.org/playwright-core/latest)). The browsers page shows ~281 MB for full Chromium ([Playwright browsers](https://playwright.dev/docs/browsers)).
- **Measured (M, amd64), using `--only-shell --with-deps` on `node:24-trixie-slim`.**
  - The layer is **700 MB**: 292 MB `chromium_headless_shell-1260`, 5 MB ffmpeg, 14 MB `node_modules`, 22 MB npm cache, and about 367 MB of OS packages (by subtraction).
  - Speed: launch 0.2 s, render 0.68 s, 1.6 s cold export.
  - Memory: **peak 442 MiB**. With `--cpus=1 --memory=512m`: 2.3 s, peak 365 MiB.
- **Verdict.** It looks the same as 1a but costs more space and memory, and `install-deps` pulls in more OS packages. Its advantage is that the browser version is pinned to the library version.

#### 1c. Slimmer Chromium options

- **Alpine `chromium-headless-shell`.**
  - Alpine edge aarch64 has 159.0.8154.58-r1: **83.4 MiB package, 187.3 MiB installed**, with 68 dependencies including `gtk4.0`, `mesa-dri-gallium`, `icu-data-full` and `chromium-swiftshader` ([Alpine pkgs](https://pkgs.alpinelinux.org/package/edge/community/aarch64/chromium-headless-shell)). The full `chromium` package is 142.8 MiB / 301.3 MiB installed ([Alpine pkgs](https://pkgs.alpinelinux.org/package/edge/community/aarch64/chromium)).
  - Stable branch v3.23 has only 149.0.7827.53 ([Alpine pkgs search](https://pkgs.alpinelinux.org/packages?name=chromium*&branch=v3.23&arch=aarch64)).
  - The GTK4 and Mesa dependencies eat most of the musl size advantage. Playwright doesn't support musl, so Puppeteer would be the only driver.
  - The total image size is not measured. Worth trying only if the rest of the app is already on Alpine.
- **`@sparticuz/chromium`.** It describes itself as "A headless Chromium binary for AWS Lambda and other serverless platforms".
  - "Starting at Chromium v135, arm64 binaries are available as a Lambda layer zip and a pack tar", but "The npm package (`@sparticuz/chromium`) includes only x64 binaries". On arm64 you need `@sparticuz/chromium-min` plus a pack.
  - It is "designed to be run on a vanilla Lambda instance", and for Dockerfile-based deployments the README suggests distro packages may be better. It ships only Open Sans, and its memory guidance is 512 MB minimum, 1600 MB recommended ([README](https://github.com/Sparticuz/chromium)).
  - Sizes: v158.0.1 packs are 69.8 MB (arm64) and 76.5 MB (x64) ([release assets](https://github.com/Sparticuz/chromium/releases)). The npm package is 76.5 MB unpacked ([registry](https://registry.npmjs.org/@sparticuz/chromium/latest)).
  - **Not a fit**: it is tied to Lambda, needs a per-arch download step, and saves nothing over the Debian package.
- **Puppeteer's bundled Chrome for Testing on arm64.**
  - CfT now lists `linux-arm64` for `chrome`, `chrome-headless-shell` and `chromedriver` (stable 159.0.8154.112) ([CfT JSON](https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json)), "supported since v153.0.8001.0" ([CfT README](https://github.com/GoogleChromeLabs/chrome-for-testing)).
  - `@puppeteer/browsers` 3.2.0 (2026-08-11) added "allow downloading CfT linux-arm64" ([changelog](https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/browsers/CHANGELOG.md)).
  - Puppeteer 26.2.0 maps to CfT 160.0.8195.19 ([supported browsers](https://pptr.dev/supported-browsers)).
  - Background: Google announced on 2026-03-12 that Chrome itself would come to ARM64 Linux in Q2 2026 ([Google blog](https://blog.google/chromium/bringing-chrome-to-arm64-linux-devices/)).
  - This is a workable alternative to 1a, but you still need the same OS libraries.

### 2. Typst

- **arm64.** v0.15.1 (2026-07-17) has official release assets `typst-aarch64-unknown-linux-musl.tar.xz` (16.2 MB) and `typst-x86_64-unknown-linux-musl.tar.xz` (17.5 MB), plus armv7 and riscv64 ([GitHub releases API](https://api.github.com/repos/typst/typst/releases/latest)). There is also a `ghcr.io/typst/typst` image ([README](https://github.com/typst/typst)).
- **Size (M).** Extracted, the static binary is **48.7 MB (aarch64)** and **55.7 MB (x86_64)**. It is statically linked against musl, so it needs no OS packages.
  - The CLI has an `embedded-fonts` feature and `--ignore-embedded-fonts` / `--font-path` / `TYPST_FONT_PATHS` options ([args.rs](https://raw.githubusercontent.com/typst/typst/main/crates/typst-cli/src/args.rs), [README](https://github.com/typst/typst)). It renders without system fonts, but you would ship the UI's font with `--font-path` to match the UI.
- **Integration.**
  - `--input key=value` → `sys.inputs.key` ([sys docs](https://typst.app/docs/reference/foundations/sys/)). Note JSON can be passed and parsed with `json(bytes(...))`.
  - The input file can be `-` (stdin) and output can be `-` (stdout) ([args.rs](https://raw.githubusercontent.com/typst/typst/main/crates/typst-cli/src/args.rs)), so Fastify can stream it without temp files. Images must still be readable from the project root, or passed in as bytes.
- **Fidelity.**
  - Links: "Typst will automatically generate a tooltip description for links" in PDF ([link docs](https://typst.app/docs/reference/model/link/)). My PDF had 5 link annotations (**M**).
  - Images: `image` supports PNG, JPEG, GIF, SVG, WebP and PDF; `width` takes a relative length ([image docs](https://typst.app/docs/reference/visualize/image/)). `width: 100%` scaled the image to the text width (**M**).
  - Long URLs: the 170-character URL broke across lines with no hyphen inserted (**M**). Typst skips hyphenation for links by default ([link docs](https://typst.app/docs/reference/model/link/)).
- **Measured (M).** 0.14 s cold export and **peak 108 MiB**, including the Node parent. With `--cpus=1 --memory=512m`: 0.17 s / 102 MiB.
- **Keeping the look in step.** You need a separate `note.typ` template that mirrors the UI's typography, colours and spacing. It is small for this Note model (title, paragraphs, image, link, file chip), but every UI restyle needs a matching template change.
- **Node bindings.**
  - `@myriaddreamin/typst-ts-node-compiler` 0.7.0 is a native addon with prebuilt `linux-arm64-gnu` / `-musl` / `x64-gnu` / `-musl` packages ([registry](https://registry.npmjs.org/@myriaddreamin/typst-ts-node-compiler/latest)). The arm64-gnu binary is 48.8 MB unpacked ([registry](https://registry.npmjs.org/@myriaddreamin/typst-ts-node-compiler-linux-arm64-gnu/latest)).
  - The package README says only that it is a native addon and points to external docs. It does not state which Typst version it bundles ([typst.node README](https://github.com/Myriad-Dreamin/typst.ts/tree/main/packages/typst.node)).
  - The `typst` npm package is a community wrapper at version 0.10.0-8 with `@typst-community/*` binaries ([registry](https://registry.npmjs.org/typst/latest)). Its version string suggests it tracks an old Typst; I have not verified this.
  - **Prefer the official CLI as a subprocess.**

### 3. WeasyPrint (Python subprocess)

- **Install.** Docs: "Python ≥ 3.10.0" and "Pango ≥ 1.44.0". On Debian ≥ 11: `apt install weasyprint` ([first steps](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html)).
  - Debian trixie ships **62.3-1** as an `all` package: 233.6 kB, 1,250 kB installed ([packages.debian.org](https://packages.debian.org/trixie/weasyprint)). Upstream is at v70.0 (2026-09-08) ([GitHub releases API](https://api.github.com/repos/Kozea/WeasyPrint/releases/latest)).
  - It depends on `python3`, Pango, Pillow, fonttools and other packages, which Debian builds for arm64. Upstream doesn't state CPU architectures.
- **Measured (M).** The layer is **396 MB** on amd64, including Python and `fonts-liberation`. 0.38 s cold export, **peak 141 MiB**.
- **Fidelity.**
  - Links: "Hyperlinks will be clickable in PDF viewers that support them" ([API reference](https://doc.courtbouillon.org/weasyprint/stable/api_reference.html)). My PDF had 5 link annotations (**M**).
  - Wrapping: it supports `overflow-wrap` and `word-break: break-all`. Full `@page` support.
  - Layout: flexbox "works for simple use cases but is not deeply tested", and grid "works for simple cases, but has some limitations" ([API reference](https://doc.courtbouillon.org/weasyprint/stable/api_reference.html)).
  - Speed: "WeasyPrint is often slower than other web engines" and "Avoiding large CSS frameworks can drastically reduce the rendering time" ([common use cases](https://doc.courtbouillon.org/weasyprint/stable/common_use_cases.html)).
- **Keeping the look in step.** You can reuse the HTML, but not reliably the Tailwind CSS. Tailwind v4 targets Chrome 111 / Safari 16.4 / Firefox 128 ([Tailwind compatibility](https://tailwindcss.com/docs/compatibility)), and WeasyPrint is its own CSS engine, not a browser. In practice you would write a separate print stylesheet. It also adds a whole Python runtime to a Node image.

### 4. `@react-pdf/renderer`

- **Package.** 4.9.2 is pure JS (pdfkit fork, Yoga layout) ([registry](https://registry.npmjs.org/@react-pdf/renderer/latest)). On Node it offers `renderToFile`, `renderToBuffer` and `renderToStream` ([Node docs](https://react-pdf.org/docs/v4/node)).
- **Fidelity.**
  - `<Link src>` makes hyperlinks ([Link](https://react-pdf.org/docs/v4/components/link)).
  - `<Image>` takes only JPG or PNG ([Image](https://react-pdf.org/docs/v4/components/image)), so WebP, GIF or HEIC uploads would need converting first.
  - Tailwind: `@react-pdf/tailwind` converts "a compatible subset of the Tailwind CSS class syntax". Yoga differs from the web, for example "`flex-direction` defaults to column", and some utilities are unsupported ([Tailwind page](https://react-pdf.org/docs/v4/tailwind)).
- **Measured (M).** 27 MB `node_modules` (with React), 0.16 s cold export, **peak 122 MiB**.
  - The long URL wrapped, but **hyphens were inserted inside the URL** ("seg-ment"). Users who copy the text would get a wrong URL. It produced 3 link annotations (vs 5 for the others).
- **Keeping the look in step.** It reuses React, but not the DOM components: you need `<View>`/`<Text>` versions of the Note components.

### 5. pdfkit and pdfmake

- **pdfkit.** 0.21.0, 4.8 MB unpacked ([registry](https://registry.npmjs.org/pdfkit/latest)); my measured `node_modules` is 12 MB.
  - Text wraps to `width`, and `link` is "a URL to link this text to (shortcut to create an annotation)". `lineBreak: 'whitespace'` exists, but the docs don't say how they break a long unbroken word ([text docs](https://pdfkit.org/docs/text.html)). In my test the URL broke within the margin (**M**).
  - Images: JPEG and PNG only, with `width`/`fit`/`scaleDown` and a `link` option ([images docs](https://pdfkit.org/docs/images.html), [annotations](https://pdfkit.org/docs/annotations.html)).
  - Measured (**M**): 0.06 s, **peak 66 MiB**. This is the lightest option.
- **pdfmake.** 0.3.16, 12.1 MB unpacked, built on pdfkit ([registry](https://registry.npmjs.org/pdfmake/latest)). It uses a declarative JSON document, `link` for URLs ([links](https://pdfmake.github.io/docs/0.3/document-definition-object/links/)), and JPEG/PNG with `width`/`fit`/`cover` ([images](https://pdfmake.github.io/docs/0.3/document-definition-object/images/)).
- **Keeping the look in step.** Both need a hand-written layout in code, with no CSS at all. They need the most upkeep for visual parity, but have the smallest footprint and no arch concerns.

## Recommendation (ranked for fridge-notes)

1. **`puppeteer-core` + Debian `chromium-headless-shell` on `node:<lts>-trixie-slim`.** The UI is React + Tailwind and the PDF should look like the Note. This is the only option that reuses both the components and the compiled CSS, so a UI restyle changes the PDF for free.
   - Debian builds it for arm64 and amd64 from the same `apt-get` line, with security updates.
   - It is the leanest Chromium I measured: 561 MB layer, ~340 MiB peak vs Playwright's 700 MB / ~440 MiB.
   - Launch it only when an export is requested (or keep one browser and close it after an idle timeout). Then a 2 GB Pi pays nothing when idle.
   - Use `headless: 'shell'`, `setContent` with JavaScript disabled, requests blocked or images inlined, `--init`, and preferably the sandbox.
   - Set an export timeout and allow one export at a time, so a low-RAM Pi can't be overloaded.
2. **Typst CLI subprocess.** The best footprint-to-quality ratio: a ~50 MB static binary, no OS dependencies, official aarch64 builds, ~0.14 s and ~100 MiB, and good typography, links, image scaling and URL breaking. The single cost is a second layout (`note.typ`) to keep in step with the UI by hand. Choose it if a ~0.5 GB larger image or ~340 MiB export spikes are unacceptable for the smallest Pis.
3. **Playwright `--only-shell`.** The same fidelity as #1, with the browser version pinned to the library. It is heavier (700 MB, ~440 MiB) and doesn't support musl. Use it only if the project already depends on Playwright, for example for E2E tests, and wants a single browser toolchain.
4. **WeasyPrint.** A medium footprint (~400 MB with Python) and good print CSS, but it can't be trusted with Tailwind v4's CSS. In practice that means a separate print stylesheet, plus a Python runtime in a Node image, and Debian's version is behind upstream.
5. **`@react-pdf/renderer`.** Small and fast, and it reuses React. But it needs separate `<View>`/`<Text>` components, takes only a subset of Tailwind, accepts only JPG/PNG, and hyphenated the URL in my test.
6. **pdfkit / pdfmake.** The smallest and fastest, but every visual detail is hand-coded.
7. **Not recommended:** `@sparticuz/chromium` (built for Lambda; the npm package is x64-only), Alpine Chromium (GTK4/Mesa dependencies remove the size advantage, and there is no Playwright), and the typst.ts Node addon or the `typst` npm wrapper (third-party, and the Typst version they track is unclear; use the official CLI).

## Method for my measurements

These were run on 2026-12-22 on an Intel Core Ultra 9 275HX, Docker Desktop 29.9.3 (WSL2 kernel 6.6, cgroup v2), **amd64 only**. arm64 emulation was not available, so every arm64 figure above comes from package metadata, not from measurement.

- **Images.** One multi-stage Dockerfile from `node:24-trixie-slim` with these targets:
  - `pptr`: `chromium-headless-shell` + `fonts-liberation` + `puppeteer-core@26.3.0`
  - `pw`: `playwright-core@1.66.1` + `install --with-deps --only-shell chromium`
  - `weasy`: `weasyprint` + `fonts-liberation`
  - `typst`: v0.15.1 binary
  - `pdfkit`: `pdfkit@0.21.0`
  - `reactpdf`: `@react-pdf/renderer@4.9.2` + `react@19`
- **Sizes.** Layer sizes come from `docker history`, and directory sizes from `du -sh` inside the containers.
- **Sample Note.** A title, 6 + 20 sentences of text, a 170-character unbroken URL, a 2400x1600 PNG, a file reference link and a named link. HTML engines got the same HTML/CSS (`@page A4 18mm`, `overflow-wrap:anywhere`, `img{max-width:100%}`). The others got an equivalent layout.
- **Runs.** Each engine ran 3 times in a fresh container with `--init` (Chromium with `--no-sandbox`). The tables give medians. One extra run per engine used `--cpus=1 --memory=512m`.
- **Peak memory.** `/sys/fs/cgroup/memory.peak` read at the end of the run. It covers the whole container, including Node, child processes and the page cache.
- **Checking the PDFs.** Link annotations and images were counted by decompressing the PDF streams. Page 1 of every PDF was rendered with `pdftoppm` and checked by eye for URL wrapping and image scaling.
- **Limits.** These numbers come from one fast x86 machine and one sample Note. They show relative cost, not Raspberry Pi performance.

## Sources

- Chrome for Testing README: https://github.com/GoogleChromeLabs/chrome-for-testing
- Chrome for Testing last-known-good JSON: https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json
- Google blog, Chrome for ARM64 Linux (2026-03-12): https://blog.google/chromium/bringing-chrome-to-arm64-linux-devices/
- Puppeteer system requirements: https://pptr.dev/guides/system-requirements
- Puppeteer headless modes: https://pptr.dev/guides/headless-modes
- Puppeteer Docker guide: https://pptr.dev/guides/docker
- Puppeteer configuration: https://pptr.dev/guides/configuration
- Puppeteer PDFOptions: https://pptr.dev/api/puppeteer.pdfoptions
- Puppeteer troubleshooting: https://pptr.dev/troubleshooting
- Puppeteer supported browsers: https://pptr.dev/supported-browsers
- @puppeteer/browsers changelog: https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/browsers/CHANGELOG.md
- Playwright intro / system requirements: https://playwright.dev/docs/intro
- Playwright Docker: https://playwright.dev/docs/docker
- Playwright browsers: https://playwright.dev/docs/browsers
- Playwright Page.pdf: https://playwright.dev/docs/api/class-page#page-pdf
- Playwright browsers.json: https://raw.githubusercontent.com/microsoft/playwright/main/packages/playwright-core/browsers.json
- Playwright v1.63.0 release: https://github.com/microsoft/playwright/releases/tag/v1.63.0
- Playwright v1.66.0 release: https://github.com/microsoft/playwright/releases/tag/v1.66.0
- MCR Playwright tag list: https://mcr.microsoft.com/v2/playwright/tags/list
- Debian chromium-headless-shell (trixie): https://packages.debian.org/trixie/chromium-headless-shell
- Debian chromium (trixie): https://packages.debian.org/trixie/chromium
- Debian chromium arm64 download: https://packages.debian.org/trixie/arm64/chromium/download
- Debian chromium-common (trixie): https://packages.debian.org/trixie/chromium-common
- Debian weasyprint (trixie): https://packages.debian.org/trixie/weasyprint
- Alpine chromium-headless-shell (edge, aarch64): https://pkgs.alpinelinux.org/package/edge/community/aarch64/chromium-headless-shell
- Alpine chromium (edge, aarch64): https://pkgs.alpinelinux.org/package/edge/community/aarch64/chromium
- Alpine chromium* (v3.23, aarch64): https://pkgs.alpinelinux.org/packages?name=chromium*&branch=v3.23&arch=aarch64
- @sparticuz/chromium README: https://github.com/Sparticuz/chromium
- @sparticuz/chromium releases: https://github.com/Sparticuz/chromium/releases
- Typst README: https://github.com/typst/typst
- Typst latest release (API): https://api.github.com/repos/typst/typst/releases/latest
- Typst CLI args: https://raw.githubusercontent.com/typst/typst/main/crates/typst-cli/src/args.rs
- Typst link docs: https://typst.app/docs/reference/model/link/
- Typst image docs: https://typst.app/docs/reference/visualize/image/
- Typst sys docs: https://typst.app/docs/reference/foundations/sys/
- typst.ts node package README: https://github.com/Myriad-Dreamin/typst.ts/tree/main/packages/typst.node
- WeasyPrint first steps: https://doc.courtbouillon.org/weasyprint/stable/first_steps.html
- WeasyPrint API reference: https://doc.courtbouillon.org/weasyprint/stable/api_reference.html
- WeasyPrint common use cases: https://doc.courtbouillon.org/weasyprint/stable/common_use_cases.html
- WeasyPrint latest release (API): https://api.github.com/repos/Kozea/WeasyPrint/releases/latest
- pdfkit text: https://pdfkit.org/docs/text.html
- pdfkit images: https://pdfkit.org/docs/images.html
- pdfkit annotations: https://pdfkit.org/docs/annotations.html
- pdfmake images: https://pdfmake.github.io/docs/0.3/document-definition-object/images/
- pdfmake links: https://pdfmake.github.io/docs/0.3/document-definition-object/links/
- react-pdf Node API: https://react-pdf.org/docs/v4/node
- react-pdf Link: https://react-pdf.org/docs/v4/components/link
- react-pdf Image: https://react-pdf.org/docs/v4/components/image
- react-pdf Tailwind: https://react-pdf.org/docs/v4/tailwind
- Tailwind CSS compatibility: https://tailwindcss.com/docs/compatibility
- npm registry (versions and `dist.unpackedSize`): https://registry.npmjs.org/playwright-core/latest, https://registry.npmjs.org/puppeteer-core/latest, https://registry.npmjs.org/@sparticuz/chromium/latest, https://registry.npmjs.org/pdfkit/latest, https://registry.npmjs.org/pdfmake/latest, https://registry.npmjs.org/@react-pdf/renderer/latest, https://registry.npmjs.org/@myriaddreamin/typst-ts-node-compiler/latest, https://registry.npmjs.org/@myriaddreamin/typst-ts-node-compiler-linux-arm64-gnu/latest, https://registry.npmjs.org/typst/latest
