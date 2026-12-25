import { expect, test, type Page } from '@playwright/test'
import { editor, latestNote, resetCurrentNote, shell, unique, type ApiNote } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

function deleting(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Delete this note?' })
  return {
    dialog,
    menuItem: page.getByRole('menuitem', { name: /Delete note/ }),
    cancel: dialog.getByRole('button', { name: 'Cancel' }),
    confirm: dialog.getByRole('button', { name: 'Delete' }),
    message: page.getByRole('status').filter({ hasText: /^Deleted / }),
  }
}

/** Opens the notes list, which is behind ☰ on a phone. */
async function openList(page: Page) {
  const app = shell(page)
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  return app
}

test('Cancel leaves the Note alone; Delete removes it and lands on the remaining Note', async ({
  page,
  request,
}) => {
  const remaining = unique('Remaining')
  const doomed = unique('Doomed')
  const older: ApiNote = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${older.id}`, { data: { title: remaining, body: 'still here' } })
  const shown: ApiNote = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${shown.id}`, { data: { title: doomed, body: 'going away' } })

  await page.goto('/')
  const note = editor(page)
  const app = shell(page)
  const del = deleting(page)
  await expect(note.title).toHaveText(doomed)

  await app.moreButton.click()
  await del.menuItem.click()
  await expect(del.dialog).toBeVisible()
  await expect(del.dialog).toContainText(`“${doomed}” and its Attachments will be gone for everyone`)
  await expect(del.dialog).toContainText('can’t be undone')
  await del.cancel.click()

  await expect(del.dialog).toBeHidden()
  await expect(note.title).toHaveText(doomed)
  expect((await request.get(`/api/notes/${shown.id}`)).status()).toBe(200)

  await app.moreButton.click()
  await del.menuItem.click()
  await del.confirm.click()

  await expect(del.dialog).toBeHidden()
  await expect(del.message).toHaveText(`Deleted ${doomed}. Now showing ${remaining}.`)
  await expect(note.title).toHaveText(remaining)
  await expect(note.paragraphs).toHaveText(['still here'])
  expect((await request.get(`/api/notes/${shown.id}`)).status()).toBe(404)
  await openList(page)
  await expect(app.currentRow).toContainText(remaining)
  await expect(app.row(doomed)).toHaveCount(0)
})

test('after deleting its Current note, a Device shows the Latest edited remaining Note, and still does after a reload', async ({
  page,
  request,
}) => {
  const editedLast = unique('Edited last')
  const createdLast = unique('Created last')
  const doomed = unique('Doomed')
  const early: ApiNote = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${early.id}`, { data: { title: unique('Created early'), body: 'early' } })
  const newest: ApiNote = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${newest.id}`, { data: { title: createdLast, body: 'newest created' } })
  const shown: ApiNote = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${shown.id}`, { data: { title: doomed, body: 'going away' } })

  await page.goto('/')
  const note = editor(page)
  const del = deleting(page)
  await expect(note.title).toHaveText(doomed)
  // Someone elsewhere edits the Note created first: it's now the Latest edited note.
  await request.put(`/api/notes/${early.id}`, { data: { title: editedLast, body: 'edited last' } })

  await shell(page).moreButton.click()
  await del.menuItem.click()
  await del.confirm.click()

  await expect(del.message).toHaveText(`Deleted ${doomed}. Now showing ${editedLast}.`)
  await expect(note.title).toHaveText(editedLast)
  // Remembered: a later edit elsewhere doesn't move this Device on reload.
  await request.put(`/api/notes/${newest.id}`, { data: { title: createdLast, body: 'edited after the delete' } })
  await page.reload()
  await expect(note.title).toHaveText(editedLast)
  await expect(note.paragraphs).toHaveText(['edited last'])
})

test('deleting the last Note leaves one new empty Note', async ({ page, request }) => {
  // Empty the shared space of Notes, then give the one left a Title.
  for (const { id } of await (await request.get('/api/notes')).json()) await request.delete(`/api/notes/${id}`)
  const last = unique('The last one')
  const only: ApiNote = await latestNote(request)
  await request.put(`/api/notes/${only.id}`, { data: { title: last, body: 'only text' } })

  await page.goto('/')
  const note = editor(page)
  const del = deleting(page)
  await expect(note.title).toHaveText(last)
  await shell(page).moreButton.click()
  await del.menuItem.click()
  await del.confirm.click()

  // en-AU in UTC (playwright.config.ts): the new Note's creation-date label.
  await expect(del.message).toHaveText(
    new RegExp(`^Deleted ${last}\\. Now showing \\w{3}, \\d{1,2} \\w{3} \\d{4}, \\d{1,2}:\\d{2}\\s?[ap]m\\.$`),
  )
  await expect(note.title).toHaveText('')
  await expect(note.paragraphs).toHaveText([''])
  const app = await openList(page)
  await expect(app.rows).toHaveCount(1)
  const notes: ApiNote[] = await (await request.get('/api/notes')).json()
  expect(notes).toHaveLength(1)
  expect(notes[0]!.id).not.toBe(only.id)
})

test('a new Note the server has not made yet has no Delete note until it exists', async ({ page }) => {
  await page.goto('/')
  const app = shell(page)
  const del = deleting(page)
  await expect(editor(page).title).toBeVisible()
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/notes', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.fallback()
  })

  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/notes'))
  await app.newNote()
  await app.moreButton.click()
  await expect(page.getByRole('menu', { name: 'Note actions' })).toBeVisible()
  await expect(del.menuItem).toHaveCount(0)
  await page.keyboard.press('Escape')

  release()
  await created
  await app.moreButton.click()
  await expect(del.menuItem).toBeVisible()
})
