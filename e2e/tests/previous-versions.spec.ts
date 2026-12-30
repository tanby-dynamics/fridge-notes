// Previous versions (#69): a save that arrives after the Note has gone 10
// minutes without one keeps what it replaced as a Version, and the ⋯ menu's
// Previous versions lists them, newest first, the same on every Device. An
// opened Version is compared with the Note's current text (#70), and a Revert
// to it is an ordinary save (#71). The server's clock is moved on through its
// test clock (TEST_CLOCK), so a server without one skips the tests that need a
// Version kept.
import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { autosaveOf, editor, noteTitled, resetLatestNote, saveNote, shell, test, typeAndSave, unique } from './support'

const MINUTE = 60_000

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

/** Moves the server's clock on; false when the server under test has no test clock. */
async function advanceServerClock(request: APIRequestContext, ms: number): Promise<boolean> {
  const res = await request.post('/api/test/clock', { data: { advanceMs: ms } })
  if (res.status() === 404) return false
  expect(res.ok()).toBe(true)
  return true
}

async function openPreviousVersions(page: Page, title: string | RegExp) {
  await shell(page).moreButton.click()
  await page.getByRole('menuitem', { name: 'Previous versions' }).click()
  const sheet = page.getByRole('dialog', { name: title })
  await expect(sheet).toBeVisible()
  return sheet
}

test('a save after 10 minutes without one keeps the earlier text, listed under Previous versions on every Device', async ({
  page,
  request,
  anotherDevice,
}) => {
  const title = unique('Shopping')
  const note = await noteTitled(request, title, 'milk')
  test.skip(!(await advanceServerClock(request, 0)), 'the server under test has no test clock (TEST_CLOCK)')
  await page.goto('/')
  await expect(editor(page).title).toHaveText(title)

  // A save soon after the last one keeps nothing.
  await typeAndSave(page, ' and eggs')
  let sheet = await openPreviousVersions(page, new RegExp(title))
  await expect(sheet.getByText('No previous versions yet. They’re kept now and then while you edit.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Done' }).click()

  expect(await advanceServerClock(request, 10 * MINUTE)).toBe(true)
  await typeAndSave(page, ' and bread')

  sheet = await openPreviousVersions(page, new RegExp(title))
  const entries = sheet.getByRole('listitem')
  await expect(entries).toHaveCount(1)
  await expect(entries).toHaveText(/^Today \d{1,2}:\d\d/)
  // What it holds is the text from before that save.
  const [kept] = (await (await request.get(`/api/notes/${note.id}/versions`)).json()) as Array<{ id: number }>
  const version = await (await request.get(`/api/notes/${note.id}/versions/${kept!.id}`)).json()
  expect(version).toMatchObject({ title, body: 'milk and eggs' })

  // Another Device sees the same list.
  const other = await anotherDevice()
  await other.goto('/')
  await expect(editor(other).title).toHaveText(title)
  const otherSheet = await openPreviousVersions(other, new RegExp(title))
  await expect(otherSheet.getByRole('listitem')).toHaveText(await entries.allTextContents())
})

test('Previous versions comes after Attachments and links, and is there on an Archived note too', async ({ page, request }) => {
  const title = unique('Put away')
  const note = await noteTitled(request, title)
  expect((await request.post(`/api/notes/${note.id}/archive`)).ok()).toBe(true)
  // This Device's Current note, as if it had opened it before it was archived.
  await page.addInitScript((id) => localStorage.setItem('fridge-notes.current-note-id', String(id)), note.id)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(title)

  await shell(page).moreButton.click()
  const items = await page.getByRole('menu', { name: 'Note actions' }).getByRole('menuitem').allTextContents()
  expect(items.indexOf('Previous versions')).toBe(items.indexOf('Attachments and links') + 1)
  await page.getByRole('menuitem', { name: 'Previous versions' }).click()

  const sheet = page.getByRole('dialog', { name: new RegExp(title) })
  await expect(sheet.getByText('No previous versions yet. They’re kept now and then while you edit.')).toBeVisible()
})

test('an opened Version shows what a Revert would bring back and remove, or that it’s the same as now', async ({
  page,
  request,
}) => {
  const title = unique('Shopping')
  const note = await noteTitled(request, title, 'milk\neggs')
  test.skip(!(await advanceServerClock(request, 0)), 'the server under test has no test clock (TEST_CLOCK)')
  expect(await advanceServerClock(request, 10 * MINUTE)).toBe(true)
  // The Version keeps "milk, eggs"; someone has since changed the Title and swapped eggs for bread.
  expect((await saveNote(request, note.id, { title: `${title} list`, body: 'milk\nbread' })).ok()).toBe(true)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(`${title} list`)

  let sheet = await openPreviousVersions(page, new RegExp(title))
  await sheet.getByRole('button', { name: /^Today / }).click()
  const brought = sheet.locator('ins')
  const removed = sheet.locator('del')
  await expect(removed).toHaveText([`${title} list`, 'bread'])
  await expect(brought).toHaveText([title, 'eggs'])
  await expect(sheet.getByText('milk', { exact: true })).toBeVisible()
  await expect(sheet.locator('del').last()).toHaveCSS('text-decoration-line', 'line-through')
  // It's read-only: nothing in it can be typed into.
  await expect(sheet.getByRole('textbox')).toHaveCount(0)
  // The sheet fits the screen, phone or desktop, with nothing to scroll sideways.
  const fits = await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)
  expect(fits).toBe(true)

  await sheet.getByRole('button', { name: 'Back' }).click()
  await expect(sheet.getByRole('listitem')).toHaveCount(1)
  await sheet.getByRole('button', { name: 'Done' }).click()

  // Changed back by hand, the Note matches the Version again.
  expect((await saveNote(request, note.id, { title, body: 'milk\neggs' })).ok()).toBe(true)
  await page.reload()
  await expect(editor(page).title).toHaveText(title)
  sheet = await openPreviousVersions(page, new RegExp(title))
  await sheet.getByRole('button', { name: /^Today / }).click()
  await expect(sheet.getByText('Same as now')).toBeVisible()
  await expect(sheet.locator('ins, del')).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: 'Revert to this version' })).toBeDisabled()
})

/** Replaces the whole of the body line that reads `line` with `text`, by typing. */
async function replaceLine(page: Page, line: string, text: string) {
  await editor(page).paragraphs.filter({ hasText: new RegExp(`^${line}$`) }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.type(text)
}

test('a Revert while another Device is editing: lines both changed are a Clash there, and its other changes are kept', async ({
  page,
  request,
  anotherDevice,
}) => {
  const title = unique('Shopping')
  const note = await noteTitled(request, title, 'bread\nsoy milk\neggs\nbutter\nrice\nbrie\njam')
  test.skip(!(await advanceServerClock(request, 0)), 'the server under test has no test clock (TEST_CLOCK)')
  expect(await advanceServerClock(request, 10 * MINUTE)).toBe(true)
  // The Version keeps "soy milk" and "brie"; the Note now has "milk" and "cheese".
  const now = ['bread', 'milk', 'eggs', 'butter', 'rice', 'cheese', 'jam']
  expect((await saveNote(request, note.id, { title, body: now.join('\n') })).ok()).toBe(true)
  const other = await anotherDevice()
  await page.goto('/')
  await other.goto('/')
  await expect(editor(page).paragraphs).toHaveText(now)
  await expect(editor(other).paragraphs).toHaveText(now)

  // Device B changes milk, which the Revert changes too, and butter, which it doesn't.
  // Its save is held back until A has reverted, so it arrives after the Revert.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await other.route(`**/api/notes/${note.id}`, async (route) => {
    if (route.request().method() === 'PUT') await held
    await route.continue()
  })
  const sent = other.waitForRequest((req) => req.method() === 'PUT')
  await replaceLine(other, 'milk', 'oat milk')
  await replaceLine(other, 'butter', 'butter!')
  await sent

  // Device A reverts.
  const sheet = await openPreviousVersions(page, new RegExp(title))
  await sheet.getByRole('button', { name: /^Today / }).click()
  const reverted = page.waitForResponse(
    (res) => res.request().method() === 'PUT' && (res.request().postData() ?? '').includes('"revert":true'),
  )
  await sheet.getByRole('button', { name: 'Revert to this version' }).click()
  expect((await reverted).ok()).toBe(true)
  await expect(sheet).toBeHidden()
  const version = ['bread', 'soy milk', 'eggs', 'butter', 'rice', 'brie', 'jam']
  await expect(editor(page).paragraphs).toHaveText(version)
  expect((await (await request.get(`/api/notes/${note.id}`)).json()).body).toBe(version.join('\n'))
  // What it replaced is kept too.
  expect(await (await request.get(`/api/notes/${note.id}/versions`)).json()).toHaveLength(2)

  // B's save is refused and merged: milk is a Clash, and butter! is kept.
  release()
  const dialog = other.getByRole('dialog', { name: 'Which version to keep?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('group')).toHaveCount(1)
  await expect(dialog.getByRole('group').getByText('oat milk')).toBeVisible()
  await expect(dialog.getByRole('group').getByText('soy milk')).toBeVisible()
  const saved = autosaveOf(other, 'butter!')
  await dialog.getByRole('button', { name: 'Keep mine' }).click()
  await saved
  const merged = ['bread', 'oat milk', 'eggs', 'butter!', 'rice', 'brie', 'jam']
  await expect(editor(other).paragraphs).toHaveText(merged)
  expect((await (await request.get(`/api/notes/${note.id}`)).json()).body).toBe(merged.join('\n'))
})
