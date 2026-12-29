// Changes made on another Device (ADR 0005): when this Device's window gets
// focus and the Note on screen has moved on, the other Device's changes are
// merged into the editor straight away, keeping unsaved typing, and a brief
// notice says so. There's no polling and no real-time sync.
import { expect, type Page } from '@playwright/test'
import { editor, latestNote, noteTitled, regainFocus, resetLatestNote, saveNote, test, typeAndSave, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

const updatedNotice = (page: Page) =>
  page.getByRole('status').filter({ hasText: 'Updated with changes from another device' })

/** Counts this page's saves that were refused as out of date. */
function refusals(page: Page) {
  const refused: string[] = []
  page.on('response', (res) => {
    if (res.request().method() === 'PUT' && res.status() === 409) refused.push(res.url())
  })
  return refused
}

test('with nothing unsaved, focus shows the other Device’s save and a brief notice, and typing carries on', async ({
  page,
  anotherDevice,
  request,
}) => {
  await page.goto('/')
  await expect(editor(page).root).toBeVisible()
  const other = await anotherDevice()
  await other.goto('/')
  await typeAndSave(other, 'the latest list')

  await regainFocus(page)

  await expect(editor(page).paragraphs).toHaveText(['the latest list'])
  await expect(updatedNotice(page)).toBeVisible()
  await expect(updatedNotice(other)).toHaveCount(0)
  // It doesn't block typing, and saves go on from the server's copy.
  const refused = refusals(page)
  await typeAndSave(page, ' and more')
  expect((await latestNote(request)).body).toBe('the latest list and more')
  expect(refused).toEqual([])
  // Brief: it goes by itself.
  await expect(updatedNotice(page)).toHaveCount(0, { timeout: 10_000 })
})

test('unsaved typing is kept and merged with the other Device’s save on focus, the cursor staying on its line', async ({
  page,
  request,
}) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: 'Shopping', body: 'milk\neggs' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk', 'eggs'])
  const refused = refusals(page)
  await editor(page).paragraphs.filter({ hasText: 'eggs' }).click()
  await page.keyboard.press('End')

  // Typed, and not yet saved, when someone else adds a line above it.
  await page.keyboard.type(' x6')
  await saveNote(request, id, { title: 'Shopping', body: 'tea\nmilk\neggs' })
  await regainFocus(page)

  await expect(editor(page).paragraphs).toHaveText(['tea', 'milk', 'eggs x6'])
  await expect(updatedNotice(page)).toBeVisible()
  await expect.poll(async () => (await latestNote(request)).body).toBe('tea\nmilk\neggs x6')
  // Merged on focus, not after a refused save.
  expect(refused).toEqual([])

  await typeAndSave(page, ' free range')
  await expect(editor(page).paragraphs).toHaveText(['tea', 'milk', 'eggs x6 free range'])
  expect((await latestNote(request)).body).toBe('tea\nmilk\neggs x6 free range')
})

test('my save following someone else’s is merged with theirs, and the next focus has nothing new', async ({
  page,
  anotherDevice,
  request,
}) => {
  await page.goto('/')
  await expect(editor(page).root).toBeVisible()
  const other = await anotherDevice()
  await other.goto('/')
  await typeAndSave(other, 'theirs')

  await typeAndSave(page, 'mine')

  // Both changed the one empty line: a Clash, kept both, theirs first.
  await expect(editor(page).paragraphs).toHaveText(['theirs', 'mine'])
  expect((await latestNote(request)).body).toBe('theirs\nmine')
  await regainFocus(page)
  await expect(editor(page).paragraphs).toHaveText(['theirs', 'mine'])
  await expect(updatedNotice(page)).toHaveCount(0)
})

test('my own saves never bring the notice', async ({ page }) => {
  await page.goto('/')
  await typeAndSave(page, 'one')
  await typeAndSave(page, ' two')
  await regainFocus(page)
  await typeAndSave(page, ' three')
  await regainFocus(page)

  await expect(editor(page).paragraphs).toHaveText(['one two three'])
  await expect(updatedNotice(page)).toHaveCount(0)
})

test('typing into a Note someone else deleted says so once, then shows and remembers the Latest edited note', async ({
  page,
  request,
}) => {
  const fallback = unique('Edited last')
  const createdLast = unique('Created last')
  const kept = await noteTitled(request, unique('Created early'), 'early')
  const newest = await noteTitled(request, createdLast, 'newest created')
  const doomed = await noteTitled(request, unique('Doomed'), 'going')
  const puts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT' && new URL(r.url()).pathname === `/api/notes/${doomed.id}`) puts.push(r.url())
  })
  await page.goto('/')
  const note = editor(page)
  await expect(note.paragraphs).toHaveText(['going'])

  // Someone else edits the Note created first, then deletes this one; this tab doesn't know yet.
  await saveNote(request, kept.id, { title: fallback, body: 'kept' })
  expect((await request.delete(`/api/notes/${doomed.id}`)).ok()).toBe(true)
  await note.paragraphs.last().click()
  await page.keyboard.press('End')
  const refused = page.waitForResponse((r) => r.request().method() === 'PUT' && r.status() === 404)
  await page.keyboard.type(' and more')
  await refused

  const toast = page.getByRole('status').filter({ hasText: /deleted elsewhere/ })
  await expect(toast).toHaveCount(1)
  await expect(note.title).toHaveText(fallback)
  await expect(note.paragraphs).toHaveText(['kept'])
  // No retries against the deleted Note, and no second toast.
  await page.keyboard.type('x')
  await page.waitForTimeout(1500)
  expect(puts).toHaveLength(1)
  await expect(toast).toHaveCount(1)

  // Remembered: a later edit elsewhere doesn't move this Device on reload.
  await saveNote(request, newest.id, { title: createdLast, body: 'edited after' })
  await page.reload()
  await expect(note.title).toHaveText(fallback)
})
