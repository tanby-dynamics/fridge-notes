import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { editor, resetCurrentNote, shell, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

const PDF_REQUEST = /\/api\/notes\/\d+\/pdf\?/

/** Every page's text. */
async function pdfText(bytes: Buffer): Promise<string> {
  const task = getDocument({ data: new Uint8Array(bytes) })
  const doc = await task.promise
  const texts: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent()
    texts.push(content.items.map((i) => ('str' in i ? i.str : '')).join(''))
  }
  await task.destroy()
  return texts.join('\n')
}

/** Holds the requests matching `pattern` until released, rewriting their URL if asked. */
async function hold(context: BrowserContext, pattern: RegExp, { method = 'GET', rewrite = (u: URL) => u } = {}) {
  let release!: () => void
  const released = new Promise<void>((r) => (release = r))
  const held = { release, requestedAt: 0 }
  await context.route(pattern, async (route) => {
    if (route.request().method() !== method) return route.fallback()
    held.requestedAt ||= Date.now()
    await released
    await route.continue({ url: rewrite(new URL(route.request().url())).href })
  })
  return held
}

async function exportFromMenu(page: Page) {
  const tab = page.waitForEvent('popup')
  await shell(page).moreButton.click()
  await page.getByRole('menuitem', { name: /Export PDF/ }).click()
  return tab
}

test('Export PDF straight after typing saves first, says it is preparing, then shows a PDF with that text', async ({
  page,
  context,
}) => {
  const text = unique('Typed just now')
  await page.goto('/')
  await editor(page).paragraphs.first().click()
  const save = await hold(context, /\/api\/notes\/\d+$/, { method: 'PUT' })
  let pdfRequested = false
  context.on('request', (req) => {
    if (PDF_REQUEST.test(req.url())) pdfRequested = true
  })
  await page.keyboard.type(text)
  const typedAt = Date.now()

  const tab = await exportFromMenu(page)

  // The save is held, so the tab is still preparing and hasn't asked for the PDF.
  await expect(tab.getByText('Preparing PDF…')).toBeVisible()
  await expect.poll(() => save.requestedAt).toBeGreaterThan(0)
  // Within the autosave's one-second pause, so it's the flush that saved.
  expect(save.requestedAt - typedAt).toBeLessThan(1000)
  expect(pdfRequested).toBe(false)

  // The tab's PDF, as the server sent it. (Headless Chromium has no PDF viewer to look at.)
  const served = new Promise<{ url: string; status: number; headers: Record<string, string>; body: Buffer }>((resolve) =>
    context.route(PDF_REQUEST, async (route) => {
      const res = await route.fetch()
      resolve({ url: route.request().url(), status: res.status(), headers: res.headers(), body: await res.body() })
      await route.fulfill({ response: res })
    }),
  )
  save.release()
  const res = await served
  expect(res.status).toBe(200)
  expect(res.headers['content-type']).toBe('application/pdf')
  expect(res.headers['content-disposition']).toMatch(/^inline; filename=/)
  // The browser's own time zone went with it (Playwright runs these in UTC).
  expect(new URL(res.url).searchParams.get('tz')).toBe('UTC')
  expect(await pdfText(res.body)).toContain(text)
})

test('a failed export shows the error page in the tab', async ({ page, context }) => {
  await page.goto('/')
  await expect(editor(page).title).toBeVisible()
  // A time zone that doesn't exist makes the server refuse the export.
  await hold(context, PDF_REQUEST, {
    rewrite: (url) => {
      url.searchParams.set('tz', 'Mars/Olympus_Mons')
      return url
    },
  }).then((held) => held.release())

  const tab = await exportFromMenu(page)

  await expect(tab.getByText('Couldn’t export this note as a PDF')).toBeVisible()
})
