import { expect, test, type APIRequestContext, type Download, type Locator, type Page } from '@playwright/test'
import { editor, shell } from './support'

/** A tap on a phone, a click on a desktop. */
async function press(target: Locator) {
  if (test.info().project.name === 'phone') await target.tap()
  else await target.click()
}

async function upload(request: APIRequestContext, noteId: number, kind: 'image' | 'file', file: { name: string; mimeType: string; buffer: Buffer }) {
  const res = await request.post(`/api/notes/${noteId}/attachments?kind=${kind}`, { multipart: { file } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: number }
}

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

/** A Note with an Image, a File (referenced), a File whose token was removed, and two Links, one twice. */
async function seedNote(request: APIRequestContext) {
  const note = await (await request.post('/api/notes')).json()
  const image = await upload(request, note.id, 'image', { name: 'fridge.png', mimeType: 'image/png', buffer: PNG })
  const file = await upload(request, note.id, 'file', { name: 'manual.txt', mimeType: 'text/plain', buffer: Buffer.from('the manual') })
  await upload(request, note.id, 'file', { name: 'old-receipt.zip', mimeType: 'application/zip', buffer: Buffer.alloc(2048, 1) })
  const body = [
    `[[attachment:${image.id}]]`,
    `Manual [[attachment:${file.id}]] and recipe https://example.org/recipe`,
    'Wi-Fi help at https://help.example.com/wifi',
    'Recipe again: https://example.org/recipe',
  ].join('\n')
  const saved = await request.put(`/api/notes/${note.id}`, { data: { title: 'Kitchen', body } })
  expect(saved.ok()).toBe(true)
  return { image, file }
}

async function openSheet(page: Page) {
  await press(shell(page).moreButton)
  await press(page.getByRole('menuitem', { name: /Attachments and links/ }))
  const sheet = page.getByRole('dialog', { name: /Kitchen/ })
  await expect(sheet).toBeVisible()
  return sheet
}

test('the sheet lists every Image, File and Link of the Note, with a duplicate Link once', async ({ page, request }) => {
  const { image } = await seedNote(request)
  await page.goto('/')
  await expect(editor(page).title).toHaveText('Kitchen')

  const sheet = await openSheet(page)

  const images = sheet.getByRole('region', { name: /Images/ })
  await expect(images.getByRole('heading')).toHaveText('Images · 1')
  await expect(images.getByRole('img')).toHaveCount(1)
  await expect(images.getByRole('link')).toHaveAttribute('href', `/api/attachments/${image.id}`)

  const files = sheet.getByRole('region', { name: /Files/ })
  await expect(files.getByRole('heading')).toHaveText('Files · 2')
  const fileRows = files.getByRole('listitem')
  // The one whose token was removed from the text is still listed.
  await expect(fileRows).toHaveCount(2)
  await expect(fileRows.nth(0)).toContainText('manual.txt')
  await expect(fileRows.nth(0)).toContainText('10 B')
  await expect(fileRows.nth(1)).toContainText('old-receipt.zip')
  await expect(fileRows.nth(1)).toContainText('2 KB')

  const links = sheet.getByRole('region', { name: /Links/ })
  await expect(links.getByRole('heading')).toHaveText('Links · 2')
  const linkRows = links.getByRole('listitem')
  await expect(linkRows).toHaveCount(2)
  await expect(linkRows.nth(0)).toContainText('example.org')
  await expect(linkRows.nth(0)).toContainText('https://example.org/recipe')
  await expect(linkRows.nth(1)).toContainText('help.example.com')
  await expect(linkRows.nth(1)).toContainText('https://help.example.com/wifi')

  await press(sheet.getByRole('button', { name: 'Done' }))
  await expect(sheet).toHaveCount(0)
})

test('tapping an Image opens its original, and Open opens a File and a Link', async ({ page, request }) => {
  const { image } = await seedNote(request)
  await page.route('https://example.org/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Recipe</title>' }))
  await page.goto('/')
  const sheet = await openSheet(page)

  const imagePopup = page.waitForEvent('popup')
  await press(sheet.getByRole('region', { name: /Images/ }).getByRole('link'))
  const original = await imagePopup
  expect(new URL(original.url()).pathname).toBe(`/api/attachments/${image.id}`)
  await original.close()

  // As on a File's pill: a type the browser can show goes to a new tab (where
  // the server's Content-Disposition still makes non-images download), anything
  // else downloads here.
  const files = sheet.getByRole('region', { name: /Files/ }).getByRole('listitem')
  const download = async (from: Promise<Download>) => {
    const got = await from
    const { readFileSync } = await import('node:fs')
    return { name: got.suggestedFilename(), bytes: readFileSync(await got.path()) }
  }
  // The new tab downloads as soon as it opens, so listen from the moment it
  // exists. Chromium may report that download on the opener instead.
  const inNewTab = Promise.race([
    new Promise<Download>((resolve) => page.once('popup', (tab) => tab.once('download', resolve))),
    page.waitForEvent('download'),
  ])
  await press(files.nth(0).getByRole('link', { name: 'Open' }))
  const manual = await download(inNewTab)
  expect(manual.name).toBe('manual.txt')
  expect(manual.bytes.toString()).toBe('the manual')
  const zip = await download(
    Promise.all([page.waitForEvent('download'), press(files.nth(1).getByRole('link', { name: 'Open' }))]).then(([d]) => d),
  )
  expect(zip.name).toBe('old-receipt.zip')
  expect(zip.bytes.length).toBe(2048)

  const linkPopup = page.waitForEvent('popup')
  await press(sheet.getByRole('region', { name: /Links/ }).getByRole('listitem').nth(0).getByRole('link', { name: 'Open' }))
  const link = await linkPopup
  await link.waitForLoadState()
  expect(link.url()).toBe('https://example.org/recipe')
})

test('the Links listed are the ones in the current text, typed just now', async ({ page, request }) => {
  await seedNote(request)
  await page.goto('/')
  const note = editor(page)
  await note.paragraphs.last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' and https://new.example.com/now')

  // Straight away, before autosave would have run.
  const sheet = await openSheet(page)

  const linkRows = sheet.getByRole('region', { name: /Links/ }).getByRole('listitem')
  await expect(linkRows).toHaveCount(3)
  await expect(linkRows.nth(2)).toContainText('https://new.example.com/now')
})

test('empty sections show a short empty state', async ({ page, request }) => {
  const note = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${note.id}`, { data: { title: 'Kitchen', body: 'nothing to see' } })
  await page.goto('/')
  const sheet = await openSheet(page)

  await expect(sheet.getByRole('region', { name: /Images/ })).toContainText('No Images')
  await expect(sheet.getByRole('region', { name: /Files/ })).toContainText('No Files')
  await expect(sheet.getByRole('region', { name: /Links/ })).toContainText('No Links')
})

test('the sheet slides up from the bottom on a phone, and is centred on a wide screen', async ({ page, request }) => {
  await seedNote(request)
  await page.goto('/')
  const sheet = await openSheet(page)

  const viewport = page.viewportSize()!
  // Gaps around the sheet, polled until the slide has finished.
  const gaps = async () => {
    const box = (await sheet.boundingBox())!
    return {
      top: Math.round(box.y),
      bottom: Math.round(viewport.height - (box.y + box.height)),
      left: Math.round(box.x),
      right: Math.round(viewport.width - (box.x + box.width)),
    }
  }
  if (test.info().project.name === 'phone') {
    // Starts below the screen and slides up to sit on its bottom edge, full width.
    await expect.poll(gaps).toMatchObject({ bottom: 0, left: 0, right: 0 })
    expect((await gaps()).top).toBeGreaterThan(0)
  } else {
    await expect
      .poll(async () => {
        const g = await gaps()
        return Math.abs(g.top - g.bottom) <= 1 && Math.abs(g.left - g.right) <= 1 && g.top > 0 && g.left > 0
      })
      .toBe(true)
  }
})

/** Whether a heading is set like the logo: Fredoka 600, letter spacing -0.01em (docs/design.md). */
async function expectAppHeading(heading: Locator) {
  const style = await heading.evaluate((el) => {
    const s = getComputedStyle(el)
    return { family: s.fontFamily, weight: s.fontWeight, spacing: parseFloat(s.letterSpacing) / parseFloat(s.fontSize) }
  })
  expect(style.family).toMatch(/^"?Fredoka/)
  expect(style.weight).toBe('600')
  expect(style.spacing).toBeCloseTo(-0.01, 3)
}

test('the sheet’s and the delete dialog’s headings are set in Fredoka 600', async ({ page, request }) => {
  await seedNote(request)
  await page.goto('/')
  const sheet = await openSheet(page)
  for (const heading of await sheet.getByRole('heading').all()) await expectAppHeading(heading)
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()

  await press(shell(page).moreButton)
  await press(page.getByRole('menuitem', { name: /Delete note/ }))
  const dialog = page.getByRole('dialog', { name: 'Delete this note?' })
  await expectAppHeading(dialog.getByRole('heading'))
})
