import { expect, test, type Locator } from '@playwright/test'
import { autosaveOf, editor, latestNote, resetLatestNote } from './support'

const URL_TYPED = 'https://example.com/boiler-manual'

test.beforeEach(async ({ request, context }) => {
  await resetLatestNote(request)
  // The test machine needn't reach the internet: answer for the Link's site.
  await context.route('https://example.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Boiler manual</title>' }),
  )
})

/** A tap on a phone, a click on a desktop. */
async function press(target: Locator) {
  if (test.info().project.name === 'phone') await target.tap()
  else await target.click()
}

test('a typed URL becomes a Link that a tap doesn’t open, but the pill’s Open button does', async ({ page, context, request }) => {
  await page.goto('/')
  const appUrl = page.url()
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'see page 4')
  await page.keyboard.type(`Manual: ${URL_TYPED} see page 4`)
  await saved

  const link = note.root.getByRole('link', { name: URL_TYPED })
  await expect(link).toHaveAttribute('href', URL_TYPED)

  // Tapping the Link places the cursor in it and stays in the app.
  await press(link)
  await expect(page).toHaveURL(appUrl)
  expect(context.pages()).toHaveLength(1)

  const pill = page.getByTestId('link-pill')
  await expect(pill).toBeVisible()
  await expect(pill).toContainText(URL_TYPED)

  // Open opens the Link in a new tab.
  const opened = context.waitForEvent('page')
  await press(pill.getByRole('link', { name: 'Open' }))
  const tab = await opened
  await expect(tab).toHaveURL(URL_TYPED)
  await expect(page).toHaveURL(appUrl)

  // The URL is stored as it was typed, as plain text.
  const current = await latestNote(request)
  expect(current.body).toBe(`Manual: ${URL_TYPED} see page 4`)
})

test('Ctrl-clicking a Link opens it in a new tab, staying in the app', async ({ page, context, request }) => {
  test.skip(test.info().project.name === 'phone', 'Ctrl-click needs a keyboard')
  const current = await resetLatestNote(request)
  await request.put(`/api/notes/${current.id}`, { data: { title: 'Boiler', body: `Manual: ${URL_TYPED}` } })
  await page.goto('/')
  const appUrl = page.url()

  const opened = context.waitForEvent('page')
  await editor(page).root.getByRole('link', { name: URL_TYPED }).click({ modifiers: ['ControlOrMeta'] })
  const tab = await opened
  await expect(tab).toHaveURL(URL_TYPED)
  await expect(page).toHaveURL(appUrl)
  expect(context.pages()).toHaveLength(2)
})

test('the pill’s Copy button copies the URL to the clipboard, keeping the pill up', async ({ page, context, request }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const current = await resetLatestNote(request)
  await request.put(`/api/notes/${current.id}`, { data: { title: 'Boiler', body: `Manual: ${URL_TYPED}` } })
  await page.goto('/')

  await press(editor(page).root.getByRole('link', { name: URL_TYPED }))
  const pill = page.getByTestId('link-pill')
  await expect(pill).toBeVisible()

  await press(pill.getByRole('button', { name: 'Copy' }))
  await expect(pill.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(URL_TYPED)
  await expect(pill).toBeVisible()
  expect(context.pages()).toHaveLength(1)

  // The label goes back, ready to copy again.
  await expect(pill.getByRole('button', { name: 'Copy' })).toBeVisible()
})

test('the pill goes away when the cursor leaves the Link', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type(`${URL_TYPED} and then some words`)

  await press(note.root.getByRole('link', { name: URL_TYPED }))
  await expect(page.getByTestId('link-pill')).toBeVisible()

  await page.keyboard.press('End')
  await expect(page.getByTestId('link-pill')).toBeHidden()
})

test('a Note with a URL shows it as a Link again after a reload', async ({ page, request }) => {
  const current = await resetLatestNote(request)
  await request.put(`/api/notes/${current.id}`, {
    data: { title: 'Boiler', body: `Manual (${URL_TYPED}).\nplain words here` },
  })

  await page.goto('/')
  const note = editor(page)

  await expect(note.root.getByRole('link', { name: URL_TYPED })).toHaveAttribute('href', URL_TYPED)
  await expect(note.root.getByRole('link')).toHaveCount(1)
  await expect(note.paragraphs).toHaveText([`Manual (${URL_TYPED}).`, 'plain words here'])
})

test('the pill shows a long URL in full, wrapping rather than cut off', async ({ page, request }) => {
  const long = `https://example.com/manuals/${'boiler-and-hot-water-system-'.repeat(6)}page-4`
  const current = await resetLatestNote(request)
  await request.put(`/api/notes/${current.id}`, { data: { title: 'Boiler', body: `Manual: ${long}` } })
  await page.goto('/')

  await press(editor(page).root.getByRole('link', { name: long }))
  const pill = page.getByTestId('link-pill')
  await expect(pill).toBeVisible()
  const url = pill.getByTestId('link-pill-url')
  await expect(url).toHaveText(long)
  const fit = await url.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, height: el.clientHeight, line: parseFloat(getComputedStyle(el).lineHeight) }))
  expect(fit.scroll).toBeLessThanOrEqual(fit.client)
  expect(fit.height).toBeGreaterThan(fit.line * 1.5) // it wrapped onto more lines
  const box = (await pill.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('the pill sits below the whole sticky header, banner included, over the note column', async ({ page, request }) => {
  const current = await resetLatestNote(request)
  await request.put(`/api/notes/${current.id}`, { data: { title: 'Boiler', body: `Manual: ${URL_TYPED}` } })
  await page.goto('/')
  const note = editor(page)
  await expect(note.title).toHaveText('Boiler')

  // Someone else saves: the changed-elsewhere banner shows in the header.
  await request.put(`/api/notes/${current.id}`, { data: { title: 'Boiler', body: `Manual: ${URL_TYPED}` } })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('status').filter({ hasText: /changed elsewhere/i })).toBeVisible()

  await press(note.root.getByRole('link', { name: URL_TYPED }))
  const pill = page.getByTestId('link-pill')
  await expect(pill).toBeVisible()
  const header = (await page.locator('header').boundingBox())!
  const column = (await page.locator('main').boundingBox())!
  const box = (await pill.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(header.y + header.height)
  // Centred on the note column, within it: on a wide screen that's right of the sidebar.
  expect(Math.abs(box.x + box.width / 2 - (column.x + column.width / 2))).toBeLessThanOrEqual(2)
  expect(box.x).toBeGreaterThanOrEqual(column.x)
  expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width)

  // It stays there while the Note scrolls under the header.
  await page.mouse.wheel(0, 300)
  const scrolled = (await pill.boundingBox())!
  expect(scrolled.y).toBeGreaterThanOrEqual((await page.locator('header').boundingBox())!.y + header.height)
})
