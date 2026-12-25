import { expect, test, type Locator, type Page } from '@playwright/test'
import { autosaveOf, editor } from './support'

test.beforeEach(async ({ request }) => {
  // A fresh Current note each time: Attachments stay with their Note, so a
  // reused one would carry the last test's.
  expect((await request.post('/api/notes')).ok()).toBe(true)
})

/** A tap on a phone, a click on a desktop. */
async function press(target: Locator) {
  if (test.info().project.name === 'phone') await target.tap()
  else await target.click()
}

/** Picks a file with the Insert menu's File item. */
async function addFileWithInsert(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await press(page.getByRole('button', { name: 'Insert' }))
  const chooser = page.waitForEvent('filechooser')
  await press(page.getByRole('menuitem', { name: /File/ }))
  await (await chooser).setFiles(file)
}

const MiB = 1024 * 1024

test('a File added through Insert shows as a pill with its name and size, stays after a reload, and opens', async ({
  page,
  request,
}) => {
  const bytes = Buffer.alloc(2 * MiB, 7)
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Manual: ')
  const saved = autosaveOf(page, '[[attachment:')
  await addFileWithInsert(page, { name: 'boiler-manual.zip', mimeType: 'application/zip', buffer: bytes })

  const pill = note.root.getByTestId('file-pill')
  await expect(pill).toContainText('ZIP')
  await expect(pill).toContainText('boiler-manual.zip')
  await expect(pill).toContainText('2.0 MB')
  await saved

  // It went in at the cursor, as a token in the stored text.
  const current = await (await request.get('/api/current')).json()
  expect(current.attachments).toHaveLength(1)
  expect(current.body).toBe(`Manual: [[attachment:${current.attachments[0].id}]]`)

  await page.reload()
  const reloaded = editor(page).root.getByTestId('file-pill')
  await expect(reloaded).toContainText('boiler-manual.zip')
  await expect(reloaded).toContainText('2.0 MB')

  // Tapping the pill selects it; Open gets the file (a zip downloads).
  await press(reloaded)
  const download = page.waitForEvent('download')
  await press(reloaded.getByRole('button', { name: 'Open' }))
  const file = await download
  expect(file.suggestedFilename()).toBe('boiler-manual.zip')
  const path = await file.path()
  const { readFileSync } = await import('node:fs')
  expect(readFileSync(path).equals(bytes)).toBe(true)
})

test('× removes a File from the text, and the Attachment stays with the Note', async ({ page, request }) => {
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  await page.keyboard.press('Enter')
  await addFileWithInsert(page, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  const pill = note.root.getByTestId('file-pill')
  await expect(pill).toContainText('notes.txt')

  const saved = autosaveOf(page, '"body":""')
  await press(pill)
  await press(pill.getByRole('button', { name: 'Remove notes.txt from the note' }))
  await expect(pill).toHaveCount(0)
  await saved

  const current = await (await request.get('/api/current')).json()
  expect(current.body).toBe('')
  expect(current.attachments.map((a: { filename: string }) => a.filename)).toEqual(['notes.txt'])
})

test('a file pasted into the Note uploads as a File at the cursor', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('see ')

  await page.evaluate(() => {
    const data = new DataTransfer()
    data.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'drawing.svg', { type: 'image/svg+xml' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })

  await expect(note.root.getByTestId('file-pill')).toContainText('drawing.svg')
  await expect(note.paragraphs.first()).toContainText('see')
})


test('a File pill copied within its Note pastes back as the same File; one from another Note is dropped', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  await page.keyboard.press('Enter')
  await addFileWithInsert(page, { name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await expect(note.root.getByTestId('file-pill')).toHaveCount(1)
  const { attachments } = await (await request.get('/api/current')).json()
  const id = attachments[0].id

  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'again')
  await page.evaluate((html) => {
    const data = new DataTransfer()
    data.setData('text/html', html)
    data.setData('text/plain', 'again')
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, `<p>again <span data-file="" data-attachment-id="${id}"></span> and <span data-file="" data-attachment-id="999999"></span></p>`)

  await expect(note.root.getByTestId('file-pill')).toHaveCount(2)
  await saved
  const current = await (await request.get('/api/current')).json()
  expect(current.body).toBe(`[[attachment:${id}]]\nagain [[attachment:${id}]] and`)
})

test.describe('an upload that fails', () => {
  for (const [status, body, message] of [
    [507, { error: 'Not enough space on the server' }, 'Not enough space on the server'],
    [413, { message: 'This file is over the upload cap of 1024 MB' }, 'This file is over the upload cap of 1024 MB'],
  ] as const) {
    test(`says why in its placeholder (${status})`, async ({ page }) => {
      await page.route('**/api/notes/*/attachments**', (route) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }),
      )
      await page.goto('/')
      const note = editor(page)
      await note.title.click()
      await page.keyboard.press('Enter')

      await addFileWithInsert(page, { name: 'video.mkv', mimeType: 'video/x-matroska', buffer: Buffer.alloc(1000) })

      const placeholder = note.root.getByTestId('file-upload')
      await expect(placeholder).toContainText('video.mkv')
      await expect(placeholder).toContainText(message)
      await press(placeholder.getByRole('button', { name: 'Dismiss' }))
      await expect(placeholder).toHaveCount(0)
    })
  }
})