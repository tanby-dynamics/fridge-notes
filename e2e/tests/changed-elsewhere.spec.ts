import { expect, type Page } from '@playwright/test'
import { autosaveOf, editor, latestNote, noteTitled, resetLatestNote, test, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

/** Types `text` at the end of the Note's body and waits for it to be autosaved. */
async function typeAndSave(page: Page, text: string) {
  const note = editor(page)
  await note.paragraphs.last().click()
  await page.keyboard.press('End')
  const saved = autosaveOf(page, text)
  await page.keyboard.type(text)
  await saved
}

/** The tab comes back to the foreground, as when someone switches back to it. */
async function regainFocus(page: Page) {
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

const banner = (page: Page) => page.getByRole('status').filter({ hasText: /changed elsewhere/i })

test('the banner shows when the tab regains focus after someone else saved', async ({ page, anotherDevice }) => {
  await page.goto('/')
  await expect(editor(page).root).toBeVisible()
  const other = await anotherDevice()
  await other.goto('/')

  await typeAndSave(other, 'from the other tab')
  await regainFocus(page)

  await expect(banner(page)).toBeVisible()
  await expect(banner(other)).toBeHidden()
})

test('the banner shows when my save follows someone else’s', async ({ page, anotherDevice }) => {
  await page.goto('/')
  await expect(editor(page).root).toBeVisible()
  const other = await anotherDevice()
  await other.goto('/')
  await typeAndSave(other, 'theirs')

  await typeAndSave(page, 'mine')

  await expect(banner(page)).toBeVisible()
})

test('Reload shows the other tab’s text and hides the banner', async ({ page, anotherDevice }) => {
  await page.goto('/')
  await expect(editor(page).root).toBeVisible()
  const other = await anotherDevice()
  await other.goto('/')
  await typeAndSave(other, 'the latest list')
  await regainFocus(page)
  await expect(banner(page)).toBeVisible()

  await banner(page).getByRole('button', { name: 'Reload' }).click()

  await expect(editor(page).paragraphs).toHaveText(['the latest list'])
  await expect(banner(page)).toBeHidden()
  // Still in step with the server: my next save doesn't bring the banner back.
  await typeAndSave(page, ' and more')
  await regainFocus(page)
  await expect(editor(page).paragraphs).toHaveText(['the latest list and more'])
  await expect(banner(page)).toBeHidden()
})

test('ignoring the banner, typing still autosaves and the last write wins', async ({ page, anotherDevice, request }) => {
  await page.goto('/')
  await expect(editor(page).root).toBeVisible()
  const other = await anotherDevice()
  await other.goto('/')
  await typeAndSave(other, 'theirs')
  await regainFocus(page)
  await expect(banner(page)).toBeVisible()

  await typeAndSave(page, 'mine wins')

  const current = await latestNote(request)
  expect(current.body).toBe('mine wins')
  await other.reload()
  await expect(editor(other).paragraphs).toHaveText(['mine wins'])
})

test('my own saves never show the banner', async ({ page }) => {
  await page.goto('/')
  await typeAndSave(page, 'one')
  await typeAndSave(page, ' two')
  await regainFocus(page)
  await typeAndSave(page, ' three')
  await regainFocus(page)

  await expect(editor(page).paragraphs).toHaveText(['one two three'])
  await expect(banner(page)).toBeHidden()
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
  await request.put(`/api/notes/${kept.id}`, { data: { title: fallback, body: 'kept' } })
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
  await request.put(`/api/notes/${newest.id}`, { data: { title: createdLast, body: 'edited after' } })
  await page.reload()
  await expect(note.title).toHaveText(fallback)
})
