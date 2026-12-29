// Saves from two Devices at once (ADR 0005): a save started from an
// out-of-date revision is refused, merged by line with the server's copy, shown
// in the editor and saved again, so one Device's save never wipes out the other's.
import { expect, type Page } from '@playwright/test'
import { autosaveOf, editor, latestNote, resetLatestNote, saveNote, test } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

/** Puts the cursor at the end of the paragraph holding `text`. */
async function endOf(page: Page, text: string) {
  await editor(page).paragraphs.filter({ hasText: text }).click()
  await page.keyboard.press('End')
}

/** Resolves once a save of this page's that was refused as out of date has been answered. */
const refusal = (page: Page) =>
  page.waitForResponse((res) => res.request().method() === 'PUT' && res.status() === 409)

test('two Devices adding to the end of the same list both keep their lines', async ({ page, anotherDevice, request }) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: 'Shopping', body: '- [ ] milk' })
  await page.goto('/')
  const other = await anotherDevice()
  await other.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk'])
  await expect(editor(other).paragraphs).toHaveText(['milk'])

  await endOf(other, 'milk')
  await other.keyboard.press('Enter')
  const theirs = autosaveOf(other, 'tea')
  await other.keyboard.type('tea')
  await theirs

  await endOf(page, 'milk')
  await page.keyboard.press('Enter')
  const refused = refusal(page)
  const merged = autosaveOf(page, 'tea')
  await page.keyboard.type('eggs')
  await refused
  await merged

  const both = '- [ ] milk\n- [ ] tea\n- [ ] eggs'
  expect((await latestNote(request)).body).toBe(both)
  await expect(editor(page).paragraphs).toHaveText(['milk', 'tea', 'eggs'])
  await other.reload()
  await expect(editor(other).paragraphs).toHaveText(['milk', 'tea', 'eggs'])
})

test('after a merge the cursor stays on its line and character, moved down past lines added above', async ({
  page,
  request,
}) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: null, body: 'milk\neggs' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk', 'eggs'])
  await endOf(page, 'eggs')
  // Into the middle of the line: before the s.
  await page.keyboard.press('ArrowLeft')

  // Someone else adds two lines above it.
  await saveNote(request, id, { title: null, body: 'tea\njam\nmilk\neggs' })
  const refused = refusal(page)
  const merged = autosaveOf(page, 'jam')
  await page.keyboard.type('g')
  await refused
  await merged
  await expect(editor(page).paragraphs).toHaveText(['tea', 'jam', 'milk', 'egggs'])

  const next = autosaveOf(page, 'eggggs')
  await page.keyboard.type('g')
  await next

  await expect(editor(page).paragraphs).toHaveText(['tea', 'jam', 'milk', 'eggggs'])
  expect((await latestNote(request)).body).toBe('tea\njam\nmilk\neggggs')
})

test('a selection stays on the same text after a merge', async ({ page, request }) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: null, body: 'milk\neggs' })
  await page.goto('/')
  await endOf(page, 'eggs')
  await saveNote(request, id, { title: null, body: 'tea\nmilk\neggs' })

  const refused = refusal(page)
  const merged = autosaveOf(page, 'tea')
  await page.keyboard.type('!')
  // Selected while the save waits, so the merge comes in under the selection.
  await page.keyboard.press('Shift+Home')
  await refused
  await merged
  await expect(editor(page).paragraphs).toHaveText(['tea', 'milk', 'eggs!'])

  const replaced = autosaveOf(page, 'bread')
  await page.keyboard.type('bread')
  await replaced
  expect((await latestNote(request)).body).toBe('tea\nmilk\nbread')
})
