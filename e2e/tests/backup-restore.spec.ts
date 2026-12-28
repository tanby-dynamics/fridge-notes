// Backup/Restore (#53): the app menu opens a dialog. Its Backup section's
// "Download backup" saves fridge-notes-YYYY-MM-DD.zip, a zip of notes.json and
// each Attachment's bytes (ADR 0004).
import { expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import yauzl from 'yauzl'
import { noteTitled, openAppMenu, resetLatestNote, test, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

/** Opens the Backup/Restore dialog from the app menu. */
async function openBackupRestore(page: Page) {
  const menu = await openAppMenu(page)
  await menu.getByRole('menuitem', { name: 'Backup/Restore' }).click()
  await expect(menu).toBeHidden()
  const dialog = page.getByRole('dialog', { name: 'Backup/Restore' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** A zip's entries by name. */
async function unzip(path: string): Promise<Map<string, Buffer>> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.fromBuffer(readFileSync(path), { lazyEntries: true }, (err, z) => (err ? reject(err) : resolve(z))),
  )
  const entries = new Map<string, Buffer>()
  await new Promise<void>((resolve, reject) => {
    zip.on('error', reject)
    zip.on('end', resolve)
    zip.on('entry', (entry: yauzl.Entry) => {
      zip.openReadStream(entry, async (err, stream) => {
        if (err) return reject(err)
        const parts: Buffer[] = []
        for await (const part of stream) parts.push(part as Buffer)
        entries.set(entry.fileName, Buffer.concat(parts))
        zip.readEntry()
      })
    })
    zip.readEntry()
  })
  return entries
}

test('the app menu opens Backup/Restore, which Escape, an outside tap and Close each close', async ({ page }) => {
  await page.goto('/')

  await openBackupRestore(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Backup/Restore' })).toBeHidden()

  await openBackupRestore(page)
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog', { name: 'Backup/Restore' })).toBeHidden()

  const dialog = await openBackupRestore(page)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog', { name: 'Backup/Restore' })).toBeHidden()
})

test('Download backup saves a dated zip holding every Note, Archived notes included, and their Attachments', async ({
  page,
  request,
}) => {
  const kept = await noteTitled(request, unique('Backed up'), 'kept body')
  const archived = await noteTitled(request, unique('Archived backed up'), 'put away')
  await request.post(`/api/notes/${archived.id}/archive`)
  const bytes = randomBytes(300_000)
  const upload = await request.post(`/api/notes/${kept.id}/attachments?kind=file`, {
    multipart: { file: { name: 'manual.pdf', mimeType: 'application/pdf', buffer: bytes } },
  })
  expect(upload.status()).toBe(201)
  const attachment = await upload.json()

  await page.goto('/')
  const dialog = await openBackupRestore(page)
  const download = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download backup' }).click()
  const file = await download

  // The browser runs in UTC (playwright.config.ts), so its date is UTC's.
  expect(file.suggestedFilename()).toBe(`fridge-notes-${new Date().toISOString().slice(0, 10)}.zip`)
  const entries = await unzip(await file.path())
  const backup = JSON.parse(entries.get('notes.json')!.toString('utf8'))
  expect(backup.version).toBe(1)
  type Backed = { title: string; body: string; archived: boolean; attachments: Array<{ id: number; filename: string }> }
  const byTitle = new Map<string, Backed>(backup.notes.map((n: Backed) => [n.title, n]))
  expect(byTitle.get(kept.title!)).toMatchObject({ body: 'kept body', archived: false })
  expect(byTitle.get(kept.title!)!.attachments).toEqual([expect.objectContaining({ id: attachment.id, filename: 'manual.pdf' })])
  expect(byTitle.get(archived.title!)).toMatchObject({ body: 'put away', archived: true })
  expect(entries.get(`attachments/${attachment.id}`)!.equals(bytes)).toBe(true)
})
