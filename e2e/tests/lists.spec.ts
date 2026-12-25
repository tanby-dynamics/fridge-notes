import { expect, test, type Locator } from '@playwright/test'
import { autosaveOf, editor, resetCurrentNote } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

/** What shows in a list item's marker's place: its ::before content, unquoted. */
const shownMarker = (item: Locator) =>
  item.evaluate((el) => getComputedStyle(el, '::before').content.replace(/^"|"$/g, ''))

test('Enter in a hyphen list item starts the next, and Enter in an empty one ends the list', async ({ page, request }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Shopping')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- milk')
  await page.keyboard.press('Enter')
  await page.keyboard.type('eggs')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'done')
  await page.keyboard.type('done')
  await saved

  // The hyphen doesn't show: a bullet does, in its place.
  await expect(note.paragraphs).toHaveText(['Shopping', 'milk', 'eggs', 'done'])
  await expect(note.paragraphs.nth(0)).not.toHaveClass(/note-list-item/)
  await expect(note.paragraphs.nth(1)).toHaveClass(/note-list-item/)
  await expect(note.paragraphs.nth(2)).toHaveClass(/note-list-item/)
  await expect(note.paragraphs.nth(3)).not.toHaveClass(/note-list-item/)
  expect(await shownMarker(note.paragraphs.nth(1))).toBe('•')

  // The list items sit together; ordinary paragraphs keep their spacing.
  const box = async (i: number) => (await note.paragraphs.nth(i).boundingBox())!
  const [first, second, third] = [await box(1), await box(2), await box(3)]
  expect(second.y - (first.y + first.height)).toBeLessThan(1)
  expect(third.y - (second.y + second.height)).toBeGreaterThan(4)

  // Stored as plain lines, the markers part of the text.
  const current = await (await request.get('/api/current')).json()
  expect(current.body).toBe('Shopping\n- milk\n- eggs\ndone')
})

test('Enter in a numbered list item starts the next number', async ({ page, request }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('1. boil water')
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'add tea')
  await page.keyboard.type('add tea')
  await saved

  await expect(note.paragraphs).toHaveText(['boil water', 'add tea'])
  expect(await shownMarker(note.paragraphs.nth(0))).toBe('1.')
  expect(await shownMarker(note.paragraphs.nth(1))).toBe('2.')
  const current = await (await request.get('/api/current')).json()
  expect(current.body).toBe('1. boil water\n2. add tea')
})

test('a numbered item inserted in the middle of a list renumbers the items after it, up to the list’s end', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('1. boil water')
  await page.keyboard.press('Enter')
  await page.keyboard.type('add tea')
  await page.keyboard.press('Enter')
  await page.keyboard.type('pour')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('then')
  await page.keyboard.press('Enter')
  await page.keyboard.type('1. drink')

  // A new step after "boil water".
  await note.paragraphs.nth(0).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'warm the pot')
  await page.keyboard.type('warm the pot')
  await saved

  const markers = await Promise.all([0, 1, 2, 3].map((i) => shownMarker(note.paragraphs.nth(i))))
  expect(markers).toEqual(['1.', '2.', '3.', '4.'])
  const current = await (await request.get('/api/current')).json()
  // The list after "then" is a list of its own, and keeps its numbers.
  expect(current.body).toBe('1. boil water\n2. warm the pot\n3. add tea\n4. pour\nthen\n1. drink')
})

test('Left at the start of a list item moves to the line before, and Backspace there makes it ordinary text', async ({ page, request }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('before')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- milk')
  for (let i = 0; i < 'milk'.length; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('!')
  await expect(note.paragraphs.nth(0)).toHaveText('before!')

  await page.keyboard.press('ArrowRight')
  const saved = autosaveOf(page, 'before!\\nmilk')
  await page.keyboard.press('Backspace')
  await saved
  await expect(note.paragraphs.nth(1)).not.toHaveClass(/note-list-item/)
  const current = await (await request.get('/api/current')).json()
  expect(current.body).toBe('before!\nmilk')
})

test('a wrapped list item’s lines line up with its text, not its bullet', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type(`- ${'a long list item that wraps '.repeat(8)}`)

  const item = note.paragraphs.nth(0)
  const lines = await item.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = [...range.getClientRects()].filter((r) => r.width > 0)
    return { lefts: rects.map((r) => r.left), item: el.getBoundingClientRect().left }
  })
  expect(new Set(lines.lefts.map(Math.round)).size).toBe(1)
  expect(lines.lefts[0]! - lines.item).toBeGreaterThan(10)
})
