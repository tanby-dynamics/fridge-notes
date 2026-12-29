// Captures the website's screenshots (site/screenshots/): the built app on a
// fresh data dir, seeded with three demo Notes, with "Pizza dough" open, on a
// phone and a desktop, in light and dark. Run it by hand when the UI changes,
// and commit what it writes:
//
//   npm run build && npm run screenshots -w e2e
//
// Playwright writes only PNG and JPEG, so Chromium's canvas encodes the WebP.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const outDir = join(root, 'site', 'screenshots')
const PORT = Number(process.env.SCREENSHOT_PORT ?? 3918)
const base = `http://127.0.0.1:${PORT}`

const SHOTS = [
  { name: 'phone', use: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 } },
  { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 } },
]

const dataDir = mkdtempSync(join(tmpdir(), 'fridge-notes-screenshots-'))
const server = spawn(process.execPath, [join(root, 'server', 'dist', 'main.js')], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, LOG_LEVEL: 'warn' },
  stdio: 'inherit',
})

const browser = await chromium.launch()
try {
  await waitForHealthy()
  await seed(await pizzaPicture())
  mkdirSync(outDir, { recursive: true })
  for (const shot of SHOTS) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({ ...shot.use, colorScheme, locale: 'en-AU', timezoneId: 'Australia/Sydney' })
      const page = await context.newPage()
      await page.goto(base)
      await page.getByRole('img', { name: 'dough.png' }).first().waitFor()
      await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode().catch(() => {}))))
      await page.evaluate(() => document.fonts.ready)
      // Nothing focused, so no caret or focus ring in the picture.
      await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
      const png = await page.screenshot({ animations: 'disabled' })
      const file = join(outDir, `${shot.name}-${colorScheme}.webp`)
      writeFileSync(file, await toWebp(png))
      console.log(`wrote ${file}`)
      await context.close()
    }
  }
  // The social card (og:image): PNG, the format every link preview reads.
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, colorScheme: 'light', locale: 'en-AU' })
  const page = await context.newPage()
  await page.goto(base)
  await page.getByRole('img', { name: 'dough.png' }).first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
  await page.screenshot({ path: join(outDir, 'social-card.png'), animations: 'disabled' })
  console.log(`wrote ${join(outDir, 'social-card.png')}`)
  await context.close()
} finally {
  await browser.close()
  server.kill()
  await new Promise((resolve) => server.once('exit', resolve))
  rmSync(dataDir, { recursive: true, force: true })
}

async function waitForHealthy() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/healthz`)).ok) return
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('the server did not start')
}

async function api(path, init = {}) {
  const res = await fetch(base + path, init)
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

/** Saves a Note, started from its current revision. */
async function put(id, title, body) {
  const { revision } = await api(`/api/notes/${id}`)
  return api(`/api/notes/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, body, baseRevision: revision }),
  })
}

/** Three Notes; the last one made, "Pizza dough", is the Latest edited note, which a fresh Device opens to. */
async function seed(picture) {
  const chores = await api('/api/notes/latest')
  await put(
    chores.id,
    'Bin night & chores',
    [
      'Bins go out Tuesday night. Yellow lid this week, green next week.',
      'Water the herbs on the balcony every second day.',
      'Dog has the vet on Friday at 4:30.',
    ].join('\n'),
  )

  const todo = await api('/api/notes', { method: 'POST' })
  await put(
    todo.id,
    'Homelab TODO',
    [
      'Move the Pi to the new shelf and tidy the cables.',
      'Back up the notes database: https://github.com/tanby-dynamics/fridge-notes#backing-up',
      'Read up on tunnels: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/',
      'Order a spare SD card.',
    ].join('\n'),
  )

  const pizza = await api('/api/notes', { method: 'POST' })
  const form = new FormData()
  form.append('file', new Blob([picture], { type: 'image/png' }), 'dough.png')
  const image = await api(`/api/notes/${pizza.id}/attachments?kind=image`, { method: 'POST', body: form })
  await put(
    pizza.id,
    'Pizza dough',
    [
      'Makes four bases. Start the night before.',
      `[[attachment:${image.id}]]`,
      '500 g bread flour, 325 ml warm water, 10 g salt, 4 g dried yeast, a splash of olive oil.',
      'Mix, rest 20 minutes, knead for 10. Cover and leave in the fridge overnight.',
      'Oven as hot as it goes. Recipe from https://www.example.com/pizza',
    ].join('\n'),
  )
}

/** A simple drawing of a ball of dough on a board, so the screenshots need no stock photo. */
async function pizzaPicture() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.setContent(`<body style="margin:0">
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
      <rect width="1200" height="800" fill="#86CDB9"/>
      <rect x="0" y="560" width="1200" height="240" fill="#6BB8A3"/>
      <ellipse cx="600" cy="560" rx="470" ry="150" fill="#B9834F"/>
      <ellipse cx="600" cy="540" rx="470" ry="150" fill="#D9A26A"/>
      <path d="M220 540h760M260 590h680M260 490h680" stroke="#C48D57" stroke-width="6" stroke-linecap="round"/>
      <ellipse cx="600" cy="500" rx="250" ry="70" fill="#C9B79A" opacity="0.6"/>
      <path d="M360 480c0-150 110-230 240-230s240 80 240 230c0 40-110 60-240 60s-240-20-240-60z" fill="#F5E9D3"/>
      <path d="M430 380c40-60 100-85 170-85" stroke="#FFFFFF" stroke-width="18" stroke-linecap="round" fill="none" opacity="0.8"/>
      <circle cx="210" cy="250" r="16" fill="#FFFFFF" opacity="0.7"/>
      <circle cx="260" cy="200" r="9" fill="#FFFFFF" opacity="0.7"/>
      <circle cx="960" cy="230" r="12" fill="#FFFFFF" opacity="0.7"/>
      <circle cx="1010" cy="290" r="7" fill="#FFFFFF" opacity="0.7"/>
      <rect x="880" y="110" width="190" height="190" rx="10" fill="#FFD23F" transform="rotate(8 975 205)"/>
      <circle cx="975" cy="118" r="20" fill="#E5412D"/>
    </svg></body>`)
  const png = await page.locator('svg').screenshot()
  await page.close()
  return png
}

/** Re-encodes a PNG as WebP in Chromium. */
async function toWebp(png) {
  const page = await browser.newPage()
  const dataUrl = await page.evaluate(async (src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    canvas.getContext('2d').drawImage(img, 0, 0)
    return canvas.toDataURL('image/webp', 0.85)
  }, `data:image/png;base64,${png.toString('base64')}`)
  await page.close()
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}
