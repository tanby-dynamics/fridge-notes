import { expect, test, type Page } from '@playwright/test'
import { autosaveOf, editor, resetCurrentNote, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

/** The server stops answering, as a proxy in front of it sees: every request gets a 502. */
const SERVER_PATHS = /\/(api|healthz)(\/|\?|$)/
const stopServer = (page: Page) =>
  page.route(SERVER_PATHS, (route) => route.fulfill({ status: 502, body: 'Bad Gateway' }))
const startServer = (page: Page) => page.unroute(SERVER_PATHS)

const overlay = (page: Page) => page.getByRole('alert').filter({ hasText: /can’t reach the server/i })

test('a save that fails while the server is down shows the overlay, and is saved once it’s back', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)
  await expect(note.root).toBeVisible()

  await stopServer(page)
  const text = unique('typed while down')
  await note.paragraphs.last().click()
  await page.keyboard.type(text)
  await expect(overlay(page)).toBeVisible()

  const saved = autosaveOf(page, text)
  await startServer(page)
  await saved
  await expect(overlay(page)).toBeHidden()
  await expect(note.root).toContainText(text)
})

test('opening the app while the server is down waits for it, instead of failing', async ({ page }) => {
  await stopServer(page)
  await page.goto('/')
  await expect(overlay(page)).toBeVisible()
  await expect(page.getByText(/couldn’t load the note/i)).toBeHidden()

  await startServer(page)
  await expect(editor(page).root).toBeVisible()
  await expect(overlay(page)).toBeHidden()
})
