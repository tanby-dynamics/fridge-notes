// Unsaved text kept in the browser (ADR 0005): typing whose save never went
// through, because the tab closed while the server was down or as a save was
// refused, is merged in and saved the next time the Note is opened.
import { expect, type Page } from '@playwright/test'
import { editor, latestNote, resetLatestNote, saveNote, test, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

/** The server stops answering, as a proxy in front of it sees: every request gets a 502. */
const SERVER_PATHS = /\/(api|healthz)(\/|\?|$)/
const stopServer = (page: Page) =>
  page.route(SERVER_PATHS, (route) => route.fulfill({ status: 502, body: 'Bad Gateway' }))

const overlay = (page: Page) => page.getByRole('alert').filter({ hasText: /can’t reach the server/i })

/** Puts the cursor on a new line at the end of the body. */
async function newLineAtEnd(page: Page) {
  await editor(page).paragraphs.last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
}

test('a tab closed while the server was down keeps its typing, merged in when the Note is next opened', async ({
  page,
  request,
}) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: null, body: 'milk' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk'])

  await stopServer(page)
  const typed = unique('eggs')
  await newLineAtEnd(page)
  await page.keyboard.type(typed)
  await expect(overlay(page)).toBeVisible()
  // Meanwhile someone else adds to the top.
  await saveNote(request, id, { title: null, body: 'tea\nmilk' })
  await page.close()

  const reopened = await page.context().newPage()
  await reopened.goto('/')

  await expect(editor(reopened).paragraphs).toHaveText(['tea', 'milk', typed])
  await expect.poll(async () => (await latestNote(request)).body).toBe(`tea\nmilk\n${typed}`)
})

test('a save refused as the tab closed is merged in the next time the Note is opened', async ({ page, request }) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: null, body: 'milk' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk'])

  // The tab's saves reach the server, but it's gone before any answer comes back.
  let refused!: (status: number) => void
  const answered = new Promise<number>((resolve) => (refused = resolve))
  await page.route(/\/api\/notes\/\d+$/, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    refused((await route.fetch()).status())
  })
  await saveNote(request, id, { title: null, body: 'tea\nmilk' })
  const typed = unique('eggs')
  await newLineAtEnd(page)
  await page.keyboard.type(typed)
  expect(await answered).toBe(409)
  await page.close()

  const reopened = await page.context().newPage()
  await reopened.goto('/')

  await expect(editor(reopened).paragraphs).toHaveText(['tea', 'milk', typed])
  await expect.poll(async () => (await latestNote(request)).body).toBe(`tea\nmilk\n${typed}`)
})

test('a Clash between kept typing and the server’s copy asks which version to keep', async ({ page, request }) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: null, body: 'milk' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk'])

  await stopServer(page)
  await editor(page).paragraphs.last().click()
  await page.keyboard.press('Home')
  await page.keyboard.type('oat ')
  await expect(overlay(page)).toBeVisible()
  // Before the tab closes: the save it sends as it goes can get past the outage.
  await saveNote(request, id, { title: null, body: 'soy milk' })
  await page.close()

  const reopened = await page.context().newPage()
  await reopened.goto('/')
  const dialog = reopened.getByRole('dialog', { name: 'Which version to keep?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('group').first().getByRole('button', { name: 'Keep mine' }).click()

  await expect(dialog).toBeHidden()
  await expect(editor(reopened).paragraphs).toHaveText(['oat milk'])
  await expect.poll(async () => (await latestNote(request)).body).toBe('oat milk')
})

test('typing kept for a Note deleted since is thrown away, saying so', async ({ page, request }) => {
  const made = await (await request.post('/api/notes')).json()
  await saveNote(request, made.id, { title: unique('Doomed'), body: 'milk' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk'])

  await stopServer(page)
  await newLineAtEnd(page)
  await page.keyboard.type('eggs')
  await expect(overlay(page)).toBeVisible()
  await page.close()
  expect((await request.delete(`/api/notes/${made.id}`)).ok()).toBe(true)

  const reopened = await page.context().newPage()
  await reopened.goto('/')

  await expect(reopened.getByText('This note was deleted elsewhere, so what you typed in it couldn’t be saved.')).toBeVisible()
  await expect(editor(reopened).root).not.toContainText('eggs')
  const keys = await reopened.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('unsaved-text')))
  expect(keys).toEqual([])
})

test('a save that went through as the tab closed isn’t merged in again: a line deleted since stays deleted', async ({
  page,
  request,
}) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: null, body: 'milk' })
  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk'])

  // The tab's save goes through, but it's gone before the answer comes back.
  let reached!: (status: number) => void
  const answered = new Promise<number>((resolve) => (reached = resolve))
  await page.route(/\/api\/notes\/\d+$/, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    reached((await route.fetch()).status())
  })
  const typed = unique('eggs')
  await newLineAtEnd(page)
  await page.keyboard.type(typed)
  expect(await answered).toBe(200)
  await page.close()
  // Then someone else deletes the line.
  await saveNote(request, id, { title: null, body: 'milk' })

  const reopened = await page.context().newPage()
  await reopened.goto('/')

  await expect
    .poll(() => reopened.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('unsaved-text'))))
    .toEqual([])
  await expect(editor(reopened).paragraphs).toHaveText(['milk'])
  expect((await latestNote(request)).body).toBe('milk')
})

for (const webLocks of [true, false]) {
  test(`typing kept by another tab that’s still open is left to that tab, and merged once it closes${webLocks ? '' : ', without Web Locks (plain HTTP)'}`, async ({
    page,
    request,
  }) => {
    // A page served over plain HTTP, as on a LAN, has no Web Locks; 127.0.0.1 counts as secure, so they're taken away.
    if (!webLocks) {
      await page.context().addInitScript(() =>
        Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined, configurable: true }),
      )
    }
    const { id } = await latestNote(request)
    await saveNote(request, id, { title: null, body: 'milk' })
    await page.goto('/')
    await expect(editor(page).paragraphs).toHaveText(['milk'])

    // This tab's saves never get an answer, so its typing stays kept.
    await page.route(/\/api\/notes\/\d+$/, (route) => (route.request().method() === 'PUT' ? undefined : route.continue()))
    const typed = unique('eggs')
    await newLineAtEnd(page)
    await page.keyboard.type(typed)
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('unsaved-text')).length))
      .toBe(1)

    const other = await page.context().newPage()
    await other.goto('/')
    await expect(editor(other).paragraphs).toHaveText(['milk'])
    // Give it every chance to take the other tab's typing.
    await other.evaluate(() => window.dispatchEvent(new Event('focus')))
    await other.waitForTimeout(1500)
    expect((await latestNote(request)).body).toBe('milk')
    await expect(editor(other).paragraphs).toHaveText(['milk'])

    await page.close()
    await other.evaluate(() => window.dispatchEvent(new Event('focus')))

    await expect(editor(other).paragraphs).toHaveText(['milk', typed])
    await expect.poll(async () => (await latestNote(request)).body).toBe(`milk\n${typed}`)
  })
}
