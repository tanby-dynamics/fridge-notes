import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { png } from './png'
import { autosaveOf, editor, latestNote, saveNote } from './support'

test.beforeEach(async ({ request }) => {
  // A new Latest edited note each time, for the fresh Device to open: Attachments stay with their Note.
  expect((await request.post('/api/notes')).ok()).toBe(true)
})

/** A tap on a phone, a click on a desktop. */
async function press(target: Locator) {
  if (test.info().project.name === 'phone') await target.tap()
  else await target.click()
}

/** Uploads an Image to the Current note and makes it the Note's body, through the API. */
async function noteWithImage(request: APIRequestContext, name: string, bytes: Buffer, body = (token: string) => token) {
  const current = await latestNote(request)
  const res = await request.post(`/api/notes/${current.id}/attachments?kind=image`, {
    multipart: { file: { name, mimeType: 'image/png', buffer: bytes } },
  })
  expect(res.status()).toBe(201)
  const image = await res.json()
  const token = `[[attachment:${image.id}]]`
  expect((await saveNote(request, current.id, { title: 'Photos', body: body(token) })).ok()).toBe(true)
  return { noteId: current.id as number, image }
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** The visible height of an Image: its capped box. */
const shownHeight = (image: Locator) =>
  image.evaluate((img) => img.closest('[data-testid="image"]')!.querySelector('[data-image-frame]')!.getBoundingClientRect().height)

test('an Image added through Insert shows at the full width with no sideways scroll, and is still there after a reload', async ({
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
  await press(page.getByRole('button', { name: 'Insert' }))
  const chooser = page.waitForEvent('filechooser')
  await press(page.getByRole('menuitem', { name: 'Insert Image' }))
  const picker = await chooser
  expect(picker.isMultiple()).toBe(true)
  expect(await picker.element().getAttribute('accept')).toBe('image/*')
  await picker.setFiles({ name: 'boiler.png', mimeType: 'image/png', buffer: png(1600, 1200) })

  const image = note.root.getByRole('img', { name: 'boiler.png' })
  await expect(image).toBeVisible()
  await saved

  // It went in at the cursor, as a token on its own line.
  const current = await latestNote(request)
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
  // An Image shorter than the cap shows whole, with nothing to expand.
  expect(Math.round(await shownHeight(reloaded))).toBe(Math.round(imageBox.height))
  await expect(page.getByRole('button', { name: 'Show all ↓' })).toHaveCount(0)
})

test('on a phone, Take photo in Insert opens the camera and adds the photo as an Image; a desktop has no Take photo', async ({
  page,
  request,
}) => {
  await page.goto('/')
  await editor(page).title.click()
  await press(page.getByRole('button', { name: 'Insert' }))
  const takePhoto = page.getByRole('menuitem', { name: /Take photo/ })
  if (test.info().project.name !== 'phone') {
    await expect(page.getByRole('menuitem', { name: 'Insert Image' })).toBeVisible()
    await expect(takePhoto).toHaveCount(0)
    return
  }

  const saved = autosaveOf(page, '[[attachment:')
  const chooser = page.waitForEvent('filechooser')
  await press(takePhoto)
  const picker = await chooser
  expect(picker.isMultiple()).toBe(false)
  expect(await picker.element().getAttribute('accept')).toBe('image/*')
  expect(await picker.element().getAttribute('capture')).toBe('environment')
  await picker.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png(800, 600) })

  await expect(editor(page).root.getByRole('img', { name: 'photo.png' })).toBeVisible()
  await saved
  const current = await latestNote(request)
  expect(current.attachments).toMatchObject([{ kind: 'image', filename: 'photo.png' }])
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

test('tapping an Image selects it, showing View, Download and Remove, and Remove takes it out of the text but keeps the Attachment', async ({
  page,
  request,
}) => {
  const { noteId, image: attachment } = await noteWithImage(request, 'fuse-box.png', png(800, 600), (token) => `Fuses:\n${token}\nleft to right`)
  await page.goto('/')
  const note = editor(page)
  const image = note.root.getByRole('img', { name: 'fuse-box.png' })
  await expect(image).toBeVisible()
  const view = page.getByRole('button', { name: 'View' })
  const remove = page.getByRole('button', { name: 'Remove fuse-box.png from the note' })
  await expect(view).toHaveCount(0)

  await press(image)
  await expect(note.root.getByTestId('image')).toHaveAttribute('data-selected', 'true')
  await expect(view).toBeVisible()
  await expect(remove).toBeVisible()
  await expect(remove).toHaveText('Remove')

  const saved = autosaveOf(page, 'left to right')
  await press(remove)
  await expect(image).toHaveCount(0)
  const put = await saved
  expect(JSON.parse(put.request().postData()!).body).toBe('Fuses:\nleft to right')

  const after = await (await request.get(`/api/notes/${noteId}`)).json()
  expect(after.body).toBe('Fuses:\nleft to right')
  expect(after.attachments.map((a: { id: number }) => a.id)).toEqual([attachment.id])
})

test('Download on a selected Image saves the original under its own filename, and keeps it selected', async ({ page, request }) => {
  // Wide enough that the Note shows a smaller display variant.
  const original = png(3000, 1200)
  await noteWithImage(request, 'wide.png', original)
  await page.goto('/')
  const image = editor(page).root.getByRole('img', { name: 'wide.png' })
  await press(image)
  const selected = editor(page).root.getByTestId('image')
  await expect(selected.getByRole('button')).toHaveText(['View', 'Download', 'Remove'])

  const downloading = page.waitForEvent('download')
  await press(page.getByRole('button', { name: 'Download wide.png' }))
  const file = await downloading
  expect(file.suggestedFilename()).toBe('wide.png')
  expect((await readFile(await file.path())).equals(original)).toBe(true)
  await expect(selected).toHaveAttribute('data-selected', 'true')
})

test('Remove on a Note’s only Image leaves an empty Note', async ({ page, request }) => {
  const { noteId } = await noteWithImage(request, 'only.png', png(300, 200))
  await page.goto('/')
  const image = editor(page).root.getByRole('img', { name: 'only.png' })
  await press(image)
  const saved = autosaveOf(page, '"body":""')
  await press(page.getByRole('button', { name: 'Remove only.png from the note' }))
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
  const current = await latestNote(request)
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
