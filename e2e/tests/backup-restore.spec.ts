// Backup/Restore (#53): the app menu opens a dialog. Its Backup section's
// "Download backup" saves fridge-notes-YYYY-MM-DD.zip, a zip of notes.json and
// each Attachment's bytes (ADR 0004). Its Restore section loads one back (#55),
// in Keep existing (the default), Keep both (#56), Replace if newer (#57) or
// Replace everything (#58).
//
// The specs share one server, so a Restore here adds Duplicates of every
// spec's Notes, and Replace everything deletes every Note made since its Backup.
// Specs make their own Notes in each test and never count Notes they didn't
// make, so that's harmless to the specs that run after.
import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import yauzl from 'yauzl'
import { png } from './png'
import { editor, noteTitled, openAppMenu, openList, regainFocus, resetLatestNote, saveNote, shell, test, unique, unpinAll } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

// Specs share one server: a Note left pinned would come first in their lists.
test.afterEach(async ({ request }) => {
  await unpinAll(request)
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
  expect(backup.version).toBe(2)
  type Backed = { title: string; body: string; archived: boolean; attachments: Array<{ id: number; filename: string }> }
  const byTitle = new Map<string, Backed>(backup.notes.map((n: Backed) => [n.title, n]))
  expect(byTitle.get(kept.title!)).toMatchObject({ body: 'kept body', archived: false })
  expect(byTitle.get(kept.title!)!.attachments).toEqual([expect.objectContaining({ id: attachment.id, filename: 'manual.pdf' })])
  expect(byTitle.get(archived.title!)).toMatchObject({ body: 'put away', archived: true })
  expect(entries.get(`attachments/${attachment.id}`)!.equals(bytes)).toBe(true)
})

test('a downloaded Backup restores alongside the Notes already there, keeping both of any that match', async ({ page, request }) => {
  const title = unique('Round trip')
  const note = await noteTitled(request, title, 'round trip body')
  const bytes = randomBytes(200_000)
  const upload = await request.post(`/api/notes/${note.id}/attachments?kind=file`, {
    multipart: { file: { name: 'warranty.pdf', mimeType: 'application/pdf', buffer: bytes } },
  })
  expect(upload.status()).toBe(201)

  await page.goto('/')
  const dialog = await openBackupRestore(page)
  const download = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download backup' }).click()
  const zip = await (await download).path()

  const restore = dialog.getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toBeDisabled()
  await dialog.getByLabel('Backup file').setInputFiles(zip)
  await expect(restore).toBeEnabled()
  await dialog.getByRole('radio', { name: 'Keep both' }).check()
  await restore.click()

  await expect(dialog.getByRole('status')).toContainText(/Restored: \d+ added, 0 replaced, 0 skipped/)
  const both = await notesTitled(request, title)
  expect(both).toHaveLength(2)
  for (const n of both) {
    expect(n.body).toBe('round trip body')
    expect(n.attachments).toEqual([expect.objectContaining({ filename: 'warranty.pdf', size: bytes.length })])
    const served = await request.get(`/api/attachments/${n.attachments[0].id}`)
    expect(Buffer.from(await served.body()).equals(bytes)).toBe(true)
  }
  await dialog.getByRole('button', { name: 'Close' }).click()
  // The list shows the restored Note without a reload.
  await expect((await openList(page)).row(title)).toHaveCount(2)
})

test('Keep existing, the default, skips the Duplicates and adds back the rest', async ({ page, request }) => {
  const keptTitle = unique('Kept')
  const kept = await noteTitled(request, keptTitle, 'kept body')
  const goneTitle = unique('Deleted since')
  const gone = await noteTitled(request, goneTitle, 'gone body')

  await page.goto('/')
  const dialog = await openBackupRestore(page)
  const download = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download backup' }).click()
  const zip = await (await download).path()
  expect((await request.delete(`/api/notes/${gone.id}`)).ok()).toBe(true)
  // Still a Duplicate: Titles match ignoring letter case and spaces at either end.
  const edited = keptTitle.toUpperCase()
  expect((await saveNote(request, kept.id, { title: `  ${edited} `, body: 'edited since' })).ok()).toBe(true)

  await expect(dialog.getByRole('radio', { name: 'Keep existing' })).toBeChecked()
  await expect(dialog.getByRole('radio', { name: 'Keep both' })).not.toBeChecked()
  await dialog.getByLabel('Backup file').setInputFiles(zip)
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()

  // Every other Note in the Backup is still here, so only the deleted one comes back.
  await expect(dialog.getByRole('status')).toContainText(/Restored: 1 added, 0 replaced, [1-9]\d* skipped/)
  expect((await notesTitled(request, edited)).map((n) => n.body)).toEqual(['edited since'])
  expect(await notesTitled(request, keptTitle)).toEqual([])
  expect((await notesTitled(request, goneTitle)).map((n) => n.body)).toEqual(['gone body'])
})

test('while a Restore runs the dialog shows progress and can’t be closed, and a file that isn’t a Backup ends in an error', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/restore**', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/')
  const dialog = await openBackupRestore(page)

  await dialog.getByLabel('Backup file').setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') })
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()

  await expect(dialog.getByRole('progressbar', { name: 'Restore progress' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  await expect(dialog).toBeVisible()

  release()
  await expect(dialog.getByRole('alert')).toContainText(/isn’t a backup/)
  await expect(dialog.getByRole('progressbar')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('Replace everything asks first, counting Archived notes, then leaves exactly the Backup’s Notes and moves each Device to the Latest edited note', async ({
  page,
  request,
  anotherDevice,
}) => {
  const keptTitle = unique('Kept by the backup')
  const kept = await noteTitled(request, keptTitle, 'kept body')
  const bytes = randomBytes(100_000)
  const upload = await request.post(`/api/notes/${kept.id}/attachments?kind=file`, {
    multipart: { file: { name: 'kept.pdf', mimeType: 'application/pdf', buffer: bytes } },
  })
  expect(upload.status()).toBe(201)
  const zip = Buffer.from(await (await request.get('/api/backup')).body())
  const backedUpTitles = (await allTitles(request)).sort()
  // Made after the Backup, so a Replace everything deletes them.
  const goneTitle = unique('Not in the backup')
  const gone = await noteTitled(request, goneTitle)
  const archivedGone = await noteTitled(request, unique('Archived, not in the backup'))
  await request.post(`/api/notes/${archivedGone.id}/archive`)
  await saveNote(request, gone.id, { title: goneTitle, body: 'latest' })

  // Both Devices are on the Note the Restore will delete.
  const other = await anotherDevice()
  await other.goto('/')
  await expect(editor(other).title).toHaveText(goneTitle)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(goneTitle)
  const dialog = await openBackupRestore(page)
  await dialog.getByLabel('Backup file').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zip })
  await dialog.getByRole('radio', { name: 'Replace everything' }).check()
  const count = (await allTitles(request)).length
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()

  const confirm = page.getByRole('dialog', { name: 'Replace everything?' })
  await expect(confirm).toBeVisible()
  const download = page.waitForEvent('download')
  await confirm.getByRole('link', { name: 'Download a backup first' }).click()
  expect((await download).suggestedFilename()).toMatch(/^fridge-notes-\d{4}-\d{2}-\d{2}\.zip$/)
  // Cancelling changes nothing.
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toBeHidden()
  await expect(dialog).toBeVisible()
  expect((await request.get(`/api/notes/${gone.id}`)).status()).toBe(200)
  expect(await allTitles(request)).toHaveLength(count)

  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await confirm.getByRole('button', { name: `Delete ${count} notes and restore` }).click()

  await expect(dialog.getByRole('status')).toContainText(`Restored: ${backedUpTitles.length} added, 0 replaced, 0 skipped`)
  expect((await allTitles(request)).sort()).toEqual(backedUpTitles)
  for (const id of [gone.id, archivedGone.id]) expect((await request.get(`/api/notes/${id}`)).status()).toBe(404)
  const [restored] = await notesTitled(request, keptTitle)
  expect(restored!.attachments).toEqual([expect.objectContaining({ filename: 'kept.pdf', size: bytes.length })])
  // This Device is on the Latest edited note now; the other gets there on its next load.
  await expect(editor(page).title).toHaveText(keptTitle)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect((await openList(page)).row(goneTitle)).toHaveCount(0)
  await other.reload()
  await expect(editor(other).title).toHaveText(keptTitle)
})

/** Every Note's Title, Archived notes included. */
async function allTitles(request: APIRequestContext): Promise<Array<string | null>> {
  const list: Array<{ title: string | null }> = await (await request.get('/api/notes?archived=include')).json()
  return list.map((n) => n.title)
}

type RestoredNote = { id: number; title: string | null; body: string; attachments: Array<{ id: number; filename: string; size: number }> }

/** Every Note with this Title, Archived notes included, as the API returns it. */
async function notesTitled(request: APIRequestContext, title: string): Promise<RestoredNote[]> {
  const list: Array<{ id: number; title: string | null }> = await (await request.get('/api/notes?archived=include')).json()
  const ids = list.filter((n) => n.title === title).map((n) => n.id)
  return Promise.all(ids.map(async (id) => (await request.get(`/api/notes/${id}`)).json()))
}

test('Replace if newer replaces a matching Note in place, and a Device that has it open takes the change on focus', async ({
  page,
  request,
  anotherDevice,
}) => {
  const title = unique('Replaced')
  const image = async (noteId: number, name: string) => {
    const res = await request.post(`/api/notes/${noteId}/attachments?kind=image`, {
      multipart: { file: { name, mimeType: 'image/png', buffer: png(60, 40) } },
    })
    expect(res.status()).toBe(201)
    return `[[attachment:${(await res.json()).id}]]`
  }
  // Mine, and a Duplicate saved after it, which only the Backup keeps.
  const mine = await noteTitled(request, title, 'older text')
  const mineImage = await image(mine.id, 'older.png')
  expect((await saveNote(request, mine.id, { title, body: `older text\n${mineImage}` })).ok()).toBe(true)
  await page.waitForTimeout(5)
  const newer = await noteTitled(request, title.toLowerCase(), 'newer text')
  const newerImage = await image(newer.id, 'newer.png')
  expect((await saveNote(request, newer.id, { title: title.toLowerCase(), body: `newer text\n${newerImage}` })).ok()).toBe(true)
  const backup = Buffer.from(await (await request.get('/api/backup')).body())
  expect((await request.delete(`/api/notes/${newer.id}`)).ok()).toBe(true)

  // This Device has mine open: it's the Latest edited note again.
  await page.goto('/')
  await expect(editor(page).root.getByRole('img', { name: 'older.png' })).toBeVisible()

  const other = await anotherDevice()
  await other.goto('/')
  const dialog = await openBackupRestore(other)
  await dialog.getByLabel('Backup file').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: backup })
  await dialog.getByRole('radio', { name: 'Replace if newer' }).check()
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText(/Restored: \d+ added, 1 replaced, \d+ skipped/)

  const [replaced, ...others] = await notesTitled(request, title.toLowerCase())
  expect(others).toEqual([])
  expect(await notesTitled(request, title)).toEqual([])
  expect(replaced).toMatchObject({ id: mine.id, body: expect.stringMatching(/^newer text\n\[\[attachment:\d+\]\]$/) })
  expect(replaced.attachments.map((a) => a.filename)).toEqual(['newer.png'])

  await regainFocus(page)
  await expect(page.getByRole('status').filter({ hasText: 'Updated with changes from another device' })).toBeVisible()
  await expect(editor(page).root.getByRole('img', { name: 'newer.png' })).toBeVisible()
  await expect(editor(page).root.getByRole('img', { name: 'older.png' })).toHaveCount(0)
})

test('Replace if newer on this Device changes the ⋯ menu of the Current note it pins or unpins', async ({ page, request }) => {
  const title = unique('Pinned by a restore')
  const mine = await noteTitled(request, title)
  // A Duplicate saved after it, and pinned, which only the Backup keeps.
  await page.waitForTimeout(5)
  const newer = await noteTitled(request, title)
  expect((await request.post(`/api/notes/${newer.id}/pin`)).ok()).toBe(true)
  const backup = Buffer.from(await (await request.get('/api/backup')).body())
  expect((await request.delete(`/api/notes/${newer.id}`)).ok()).toBe(true)

  await page.goto('/')
  await expect(editor(page).title).toHaveText(title)
  const dialog = await openBackupRestore(page)
  await dialog.getByLabel('Backup file').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: backup })
  await dialog.getByRole('radio', { name: 'Replace if newer' }).check()
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText(/Restored: \d+ added, 1 replaced, \d+ skipped/)
  expect(await (await request.get(`/api/notes/${mine.id}`)).json()).toMatchObject({ pinned: true })
  await dialog.getByRole('button', { name: 'Close' }).click()

  await shell(page).moreButton.click()
  await expect(page.getByRole('menuitem', { name: 'Unpin', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Pin to top', exact: true })).toHaveCount(0)
})
