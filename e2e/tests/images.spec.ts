import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { crc32, deflateSync } from 'node:zlib'
import { autosaveOf, editor } from './support'

test.beforeEach(async ({ request }) => {
  // A fresh Current note each time: Attachments stay with their Note.
  expect((await request.post('/api/notes')).ok()).toBe(true)
})

/** A tap on a phone, a click on a desktop. */
async function press(target: Locator) {
  if (test.info().project.name === 'phone') await target.tap()
  else await target.click()
}

/** A real PNG of the given size: a raster Image the browser decodes. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4)
    head.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([head, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  // Stripes, so the top and bottom of the Image differ.
  const rows: Buffer[] = []
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3, y % 200 < 100 ? 0x40 : 0xc0)
    row[0] = 0 // no filter
    rows.push(row)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Uploads an Image to the Current note and makes it the Note's body, through the API. */
async function noteWithImage(request: APIRequestContext, name: string, bytes: Buffer, body = (token: string) => token) {
  const current = await (await request.get('/api/current')).json()
  const res = await request.post(`/api/notes/${current.id}/attachments?kind=image`, {
    multipart: { file: { name, mimeType: 'image/png', buffer: bytes } },
  })
  expect(res.status()).toBe(201)
  const image = await res.json()
  const token = `[[attachment:${image.id}]]`
  expect((await request.put(`/api/notes/${current.id}`, { data: { title: 'Photos', body: body(token) } })).ok()).toBe(true)
  return { noteId: current.id as number, image }
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** The visible height of an Image: its capped box. */
const shownHeight = (image: Locator) =>
  image.evaluate((img) => img.closest('[data-testid="image"]')!.querySelector('[data-image-frame]')!.getBoundingClientRect().height)

test('a photo added through + shows at the full width with no sideways scroll, and is still there after a reload', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  await page.keyboard.type('Boiler')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Settings:')
  await page.keyboard.press('Enter')

  const saved = autosaveOf(page, '[[attachment:')
  await press(page.getByRole('button', { name: 'Add' }))
  const chooser = page.waitForEvent('filechooser')
  await press(page.getByRole('menuitem', { name: /Photo/ }))
  const picker = await chooser
  expect(picker.isMultiple()).toBe(true)
  expect(await picker.element().getAttribute('accept')).toBe('image/*')
  await picker.setFiles({ name: 'boiler.png', mimeType: 'image/png', buffer: png(1600, 1200) })

  const image = note.root.getByRole('img', { name: 'boiler.png' })
  await expect(image).toBeVisible()
  await saved

  // It went in at the cursor, as a token on its own line.
  const current = await (await request.get('/api/current')).json()
  expect(current.attachments).toMatchObject([{ kind: 'image', filename: 'boiler.png' }])
  expect(current.body.split('\n')).toEqual(['Settings:', `[[attachment:${current.attachments[0].id}]]`, ''])

  await page.reload()
  const reloaded = editor(page).root.getByRole('img', { name: 'boiler.png' })
  await expect(reloaded).toBeVisible()
  await expect(reloaded).toHaveAttribute('loading', 'lazy')
  await expect(reloaded).toHaveAttribute('decoding', 'async')
  await expect.poll(() => reloaded.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1600)

  // The full width of the Note's text, and no wider than the screen.
  const imageBox = (await reloaded.boundingBox())!
  const textBox = (await editor(page).paragraphs.first().boundingBox())!
  expect(Math.abs(imageBox.width - textBox.width)).toBeLessThanOrEqual(1)
  expect(imageBox.x).toBeGreaterThanOrEqual(0)
  expect(imageBox.x + imageBox.width).toBeLessThanOrEqual(375)
  expect(await noSidewaysScroll(page)).toBe(true)
  // A photo shorter than the cap shows whole, with nothing to expand.
  expect(Math.round(await shownHeight(reloaded))).toBe(Math.round(imageBox.height))
  await expect(page.getByRole('button', { name: 'Show all ↓' })).toHaveCount(0)
})

test('a very tall Image is capped, Show all expands it, Show less collapses it, and a reload caps it again', async ({
  page,
  request,
}) => {
  await noteWithImage(request, 'receipt.png', png(400, 3200), (token) => `Receipt:\n${token}\nPaid.`)
  await page.goto('/')
  const image = editor(page).root.getByRole('img', { name: 'receipt.png' })
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(400)
  const cap = 0.6 * page.viewportSize()!.height
  const full = (await image.boundingBox())!.height
  expect(full).toBeGreaterThan(cap * 2)

  // Capped at 60svh, showing its top, with Show all.
  await expect.poll(() => shownHeight(image)).toBeCloseTo(cap, 0)
  const showAll = page.getByRole('button', { name: 'Show all ↓' })
  await expect(showAll).toBeVisible()

  await press(showAll)
  await expect.poll(() => shownHeight(image)).toBeCloseTo(full, 0)
  const showLess = page.getByRole('button', { name: 'Show less ↑' })
  await expect(showLess).toBeVisible()
  await expect(showAll).toHaveCount(0)

  await press(showLess)
  await expect.poll(() => shownHeight(image)).toBeCloseTo(cap, 0)
  await expect(showAll).toBeVisible()

  // Expanded is view state only: never saved, so a reload starts capped.
  await press(showAll)
  await expect(showLess).toBeVisible()
  await page.reload()
  const reloaded = editor(page).root.getByRole('img', { name: 'receipt.png' })
  await expect.poll(() => reloaded.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(400)
  await expect.poll(() => shownHeight(reloaded)).toBeCloseTo(cap, 0)
  await expect(page.getByRole('button', { name: 'Show all ↓' })).toBeVisible()
  expect(await noSidewaysScroll(page)).toBe(true)
})

test('tapping an Image selects it; View opens the original, and Delete takes it out of the text but keeps the Attachment', async ({
  page,
  request,
}) => {
  const { noteId, image: attachment } = await noteWithImage(request, 'fuse-box.png', png(800, 600), (token) => `Fuses:\n${token}\nleft to right`)
  await page.goto('/')
  const note = editor(page)
  const image = note.root.getByRole('img', { name: 'fuse-box.png' })
  await expect(image).toBeVisible()
  const view = page.getByRole('button', { name: 'View' })
  const remove = page.getByRole('button', { name: 'Delete' })
  await expect(view).toHaveCount(0)

  await press(image)
  await expect(note.root.getByTestId('image')).toHaveAttribute('data-selected', 'true')
  await expect(view).toBeVisible()
  await expect(remove).toBeVisible()

  // Until the full-screen View comes, View opens the original.
  const popup = page.waitForEvent('popup')
  await press(view)
  const opened = await popup
  await expect.poll(() => new URL(opened.url()).pathname).toBe(`/api/attachments/${attachment.id}`)
  await opened.close()

  await press(image)
  const saved = autosaveOf(page, 'left to right')
  await press(remove)
  await expect(image).toHaveCount(0)
  const put = await saved
  expect(JSON.parse(put.request().postData()!).body).toBe('Fuses:\nleft to right')

  const after = await (await request.get(`/api/notes/${noteId}`)).json()
  expect(after.body).toBe('Fuses:\nleft to right')
  expect(after.attachments.map((a: { id: number }) => a.id)).toEqual([attachment.id])
})

test('Delete on a Note’s only Image leaves an empty Note', async ({ page, request }) => {
  const { noteId } = await noteWithImage(request, 'only.png', png(300, 200))
  await page.goto('/')
  const image = editor(page).root.getByRole('img', { name: 'only.png' })
  await press(image)
  const saved = autosaveOf(page, '"body":""')
  await press(page.getByRole('button', { name: 'Delete' }))
  await expect(image).toHaveCount(0)
  await saved
  expect((await (await request.get(`/api/notes/${noteId}`)).json()).body).toBe('')
})

test('image data pasted from the clipboard uploads as an Image at the cursor; a dropped PDF is a File', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('before after')
  for (let i = 0; i < 'after'.length; i++) await page.keyboard.press('ArrowLeft')

  const saved = autosaveOf(page, '[[attachment:')
  // A screenshot on the clipboard: image data with no real filename.
  await page.evaluate(async (bytes) => {
    // The editor takes up a moved cursor on selectionchange, which comes later.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, [...png(640, 480)])
  await expect(note.root.getByRole('img', { name: 'image.png' })).toBeVisible()
  await saved
  const current = await (await request.get('/api/current')).json()
  expect(current.attachments).toMatchObject([{ kind: 'image', mimeType: 'image/png' }])
  expect(current.body).toBe(`before \n[[attachment:${current.attachments[0].id}]]\nafter`)

  // A non-image dropped on the text becomes a File pill.
  await page.evaluate(() => {
    const target = document.querySelector('.ProseMirror p')!
    const box = target.getBoundingClientRect()
    const data = new DataTransfer()
    data.items.add(new File(['%PDF-1.4'], 'manual.pdf', { type: 'application/pdf' }))
    target.dispatchEvent(
      new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.left + 2, clientY: box.top + 2 }),
    )
  })
  await expect(note.root.getByTestId('file-pill')).toContainText('manual.pdf')
  await expect(note.root.getByRole('img')).toHaveCount(1)
})

test('an Image loads from its display URL, with its space reserved from the recorded dimensions before it arrives', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 375, height: 740 })
  // 3000 × 1200: the server makes a 1600 px wide display variant, and records the size.
  const { image } = await noteWithImage(request, 'wide.png', png(3000, 1200), (token) => `Before\n${token}\nAfter`)
  expect(image).toMatchObject({ width: 3000, height: 1200, hasVariant: true })

  // Hold the display variant back, so the Image can be seen before it has loaded.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  const requested: string[] = []
  await page.route(`**/api/attachments/${image.id}/**`, async (route) => {
    requested.push(new URL(route.request().url()).pathname)
    await held
    await route.continue()
  })
  await page.route(`**/api/attachments/${image.id}`, async (route) => {
    requested.push(new URL(route.request().url()).pathname)
    await route.continue()
  })

  await page.goto('/')
  const img = page.getByTestId('image').locator('img')
  await expect(img).toHaveAttribute('src', `/api/attachments/${image.id}/display`)
  await expect(img).toHaveAttribute('width', '3000')
  await expect(img).toHaveAttribute('height', '1200')
  // Not loaded yet, but already as tall as it will be: its width at 3000:1200.
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(false)
  const frame = page.getByTestId('image').locator('[data-image-frame]')
  const width = await frame.evaluate((el) => el.getBoundingClientRect().width)
  await expect.poll(() => shownHeight(img)).toBeCloseTo((width * 1200) / 3000, 0)
  const after = await editor(page).paragraphs.filter({ hasText: 'After' }).boundingBox()

  release()
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
  expect(await shownHeight(img)).toBeCloseTo((width * 1200) / 3000, 0)
  // Nothing below it moved as it arrived.
  expect((await editor(page).paragraphs.filter({ hasText: 'After' }).boundingBox())!.y).toBeCloseTo(after!.y, 0)
  expect(requested).toEqual([`/api/attachments/${image.id}/display`])
})
