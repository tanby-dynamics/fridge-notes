import { expect, test, type Locator } from '@playwright/test'
import { autosaveOf, editor, resetCurrentNote } from './support'

const URL_TYPED = 'https://example.com/boiler-manual'

test.beforeEach(async ({ request, context }) => {
  await resetCurrentNote(request)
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

test('a typed URL becomes a Link that opens only from the pill’s Open button', async ({ page, context, request }) => {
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
  const current = await (await request.get('/api/current')).json()
  expect(current.body).toBe(`Manual: ${URL_TYPED} see page 4`)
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
  const current = await resetCurrentNote(request)
  await request.put(`/api/notes/${current.id}`, {
    data: { title: 'Boiler', body: `Manual (${URL_TYPED}).\nplain words here` },
  })

  await page.goto('/')
  const note = editor(page)

  await expect(note.root.getByRole('link', { name: URL_TYPED })).toHaveAttribute('href', URL_TYPED)
  await expect(note.root.getByRole('link')).toHaveCount(1)
  await expect(note.paragraphs).toHaveText([`Manual (${URL_TYPED}).`, 'plain words here'])
})
