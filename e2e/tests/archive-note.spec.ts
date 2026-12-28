// Archive (#49): the ⋯ menu's Archive puts a Note away at once, with no dialog.
// The Device moves to the Latest edited note, and the Archived note leaves the
// notes list and search on every Device.
import { expect, type Page } from '@playwright/test'
import { editor, latestNote, noteTitled, openList, resetLatestNote, shell, test, unique, type ApiNote } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

function archiving(page: Page) {
  return {
    menu: page.getByRole('menu', { name: 'Note actions' }),
    menuItem: page.getByRole('menuitem', { name: 'Archive', exact: true }),
    message: page.getByRole('status').filter({ hasText: /^Archived / }),
  }
}


test('Archive sits directly above Delete note, archives at once, and lands on the Latest edited note', async ({
  page,
  request,
  anotherDevice,
}) => {
  const tag = `zq${Math.random().toString(36).slice(2, 8)}`
  const remaining = unique(`Remaining ${tag}`)
  const archived = unique(`Archived ${tag}`)
  await noteTitled(request, remaining, 'still here')
  const shown = await noteTitled(request, archived, 'put away')
  // Another Device has the list open before the archive.
  const other = await anotherDevice()
  await other.goto('/')
  const otherApp = await openList(other)
  await expect(otherApp.row(archived)).toHaveCount(1)

  await page.goto('/')
  const note = editor(page)
  const app = shell(page)
  const archive = archiving(page)
  await expect(note.title).toHaveText(archived)

  await app.moreButton.click()
  const items = archive.menu.getByRole('menuitem')
  const labels = await items.allTextContents()
  expect(labels.indexOf('Delete note') - labels.indexOf('Archive')).toBe(1)
  await expect(archive.menuItem.locator('svg')).toHaveCount(1)
  await archive.menuItem.click()

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(archive.message).toHaveText(`Archived ${archived}. Now showing ${remaining}.`)
  await expect(note.title).toHaveText(remaining)
  await expect(note.paragraphs).toHaveText(['still here'])
  await openList(page)
  await expect(app.currentRow).toContainText(remaining)
  await expect(app.row(archived)).toHaveCount(0)

  // Search leaves it out.
  const search = app.list.getByRole('searchbox', { name: 'Search notes' })
  await search.fill(tag)
  await expect(app.rows).toHaveCount(1)
  await expect(app.rows.first()).toContainText(remaining)

  // The other Device drops it at its next list refresh.
  await expect(otherApp.row(archived)).toHaveCount(0, { timeout: 10_000 })

  // The Note is kept, text and all.
  const kept = await (await request.get(`/api/notes/${shown.id}`)).json()
  expect(kept).toMatchObject({ title: archived, body: 'put away', archived: true })
})

test('archiving the last Note that is not archived leaves one new empty Note', async ({ page, request }) => {
  // Put every Note away, then give the one left a Title.
  for (const { id } of await (await request.get('/api/notes')).json()) await request.post(`/api/notes/${id}/archive`)
  const last = unique('The last one')
  const only: ApiNote = await latestNote(request)
  await request.put(`/api/notes/${only.id}`, { data: { title: last, body: 'only text' } })

  await page.goto('/')
  const note = editor(page)
  const archive = archiving(page)
  await expect(note.title).toHaveText(last)
  await shell(page).moreButton.click()
  await archive.menuItem.click()

  // en-AU in UTC (playwright.config.ts): the new Note's creation-date label.
  await expect(archive.message).toHaveText(
    new RegExp(`^Archived ${last}\\. Now showing \\w{3}, \\d{1,2} \\w{3} \\d{4}, \\d{1,2}:\\d{2}\\s?[ap]m\\.$`),
  )
  await expect(note.title).toHaveText('')
  const app = await openList(page)
  await expect(app.rows).toHaveCount(1)
  const notes: ApiNote[] = await (await request.get('/api/notes')).json()
  expect(notes).toHaveLength(1)
  expect(notes[0]!.id).not.toBe(only.id)
})

test('an Archive the server refuses says so, and the Device stays on the Note', async ({ page, request }) => {
  const target = unique('Refused archive')
  const shown = await noteTitled(request, target, 'still mine')
  await page.goto('/')
  const note = editor(page)
  await expect(note.title).toHaveText(target)
  await page.route(`**/api/notes/${shown.id}/archive`, (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"disk full"}' }),
  )

  await shell(page).moreButton.click()
  await archiving(page).menuItem.click()

  await expect(page.getByRole('alert')).toContainText('Couldn’t archive this note:')
  await expect(note.title).toHaveText(target)
  await expect(archiving(page).message).toHaveCount(0)
  expect(await (await request.get(`/api/notes/${shown.id}`)).json()).toMatchObject({ archived: false })
})