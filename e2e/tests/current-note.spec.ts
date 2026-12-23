import { expect, test } from '@playwright/test'
import { autosaveOf, editor, resetCurrentNote } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

test('a Title and body typed into the Current note are still there after a reload', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.type('Shopping')
  await page.keyboard.press('Enter')
  await page.keyboard.type('milk')
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'eggs')
  await page.keyboard.type('eggs')
  await saved

  await page.reload()

  await expect(note.title).toHaveText('Shopping')
  await expect(note.paragraphs).toHaveText(['milk', 'eggs'])
  await expect(note.topBarLabel).toHaveText('Shopping')
})

test('Enter in the Title moves to the body without splitting the Title', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.type('Groceries')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await page.keyboard.type('apples')

  await expect(note.title).toHaveCount(1)
  await expect(note.title).toHaveText('Groceries')
  await expect(note.paragraphs).toHaveText(['apples'])
})

test('Backspace at the start of the body moves into the Title without merging', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.type('Title')
  await page.keyboard.press('Enter')
  await page.keyboard.type('body')
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('!')

  await expect(note.title).toHaveText('Title!')
  await expect(note.paragraphs).toHaveText(['body'])
})

test('Shift+Enter does what Enter does: leaves the Title, then starts new paragraphs', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.type('List')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('one')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('two')

  await expect(note.title).toHaveText('List')
  await expect(note.paragraphs).toHaveText(['one', 'two'])
  await expect(note.root.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(0)
})

test('an untitled Note shows its creation date in place of the Title', async ({ page, request }) => {
  const current = await resetCurrentNote(request)
  await page.goto('/')
  const note = editor(page)

  // en-AU in UTC (playwright.config.ts), for example "Wed, 23 Dec 2026, 10:30 am".
  const created = new Date(current.createdAt)
  const day = String(created.getUTCDate())
  const year = String(created.getUTCFullYear())
  const label = new RegExp(`^\\w{3}, ${day} \\w{3} ${year}, \\d{1,2}:\\d{2}\\s?[ap]m$`)

  await expect(note.title).toHaveText('')
  await expect(note.title).toHaveAttribute('data-placeholder', label)
  await expect(note.topBarLabel).toHaveText(label)
})

test('an emptied Title is saved as untitled', async ({ page, request }) => {
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  let saved = autosaveOf(page, 'Temporary')
  await page.keyboard.type('Temporary')
  await saved

  saved = autosaveOf(page, '"title":null')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await saved

  const current = await (await request.get('/api/current')).json()
  expect(current.title).toBeNull()
})

test('the save when the tab is hidden uses keepalive, so it survives the page going away', async ({ page }) => {
  await page.addInitScript(() => {
    const puts: Array<{ body: string; keepalive: boolean }> = []
    ;(window as unknown as { puts: typeof puts }).puts = puts
    const original = window.fetch.bind(window)
    window.fetch = (input, init) => {
      if (init?.method === 'PUT') puts.push({ body: String(init.body), keepalive: init.keepalive === true })
      return original(input, init)
    }
  })
  await page.goto('/')
  const note = editor(page)
  await note.title.click()
  const text = `left before the autosave ${Date.now()}`
  await page.keyboard.type(text)

  // Hidden straight away, before the autosave's delay is up.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const puts = () => page.evaluate(() => (window as unknown as { puts: Array<{ body: string; keepalive: boolean }> }).puts)
  await expect.poll(async () => (await puts()).filter((p) => p.body.includes(text))).toEqual([
    { body: expect.stringContaining(text), keepalive: true },
  ])
})
