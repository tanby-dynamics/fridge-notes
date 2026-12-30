import { test as base, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'

/** A Note's Title and body, as the API takes them. */
export interface NoteText {
  title: string | null
  body: string
}

export interface ApiNote {
  id: number
  title: string | null
  body: string
  createdAt: string
  revision: number
}

/** The Latest edited note: the Note most recently created or saved, by anyone. */
export async function latestNote(request: APIRequestContext): Promise<ApiNote> {
  const res = await request.get('/api/notes/latest')
  expect(res.ok()).toBe(true)
  return res.json()
}

/**
 * Saves a Note's Title and body through the API, started from its current
 * revision (read first), as a Device that's up to date saves it: someone
 * else's save, as far as a page under test knows. The response as it comes back.
 */
export async function saveNote(request: APIRequestContext, id: number, content: NoteText) {
  const read = await request.get(`/api/notes/${id}`)
  if (!read.ok() && read.status() !== 404) throw new Error(`reading Note ${id} for its revision: ${read.status()}`)
  // A Note that isn't there has no revision; the save goes anyway, for its 404.
  const baseRevision = read.ok() ? ((await read.json()) as ApiNote).revision : 0
  return request.put(`/api/notes/${id}`, { data: { ...content, baseRevision } })
}

/**
 * Empties the Latest edited note through the API, so each test starts from a
 * blank Note. Each test's page is a fresh Device, which opens to that Note.
 */
export async function resetLatestNote(request: APIRequestContext): Promise<ApiNote> {
  const latest = await latestNote(request)
  const res = await saveNote(request, latest.id, { title: null, body: '' })
  expect(res.ok()).toBe(true)
  return res.json()
}

/** Unpins every Pinned note through the API. */
export async function unpinAll(request: APIRequestContext): Promise<void> {
  const list: Array<{ id: number; pinned: boolean }> = await (await request.get('/api/notes')).json()
  for (const { id, pinned } of list) if (pinned) expect((await request.post(`/api/notes/${id}/unpin`)).ok()).toBe(true)
}

/** Makes a Note with a Title through the API. It becomes the Latest edited note. */
export async function noteTitled(request: APIRequestContext, title: string, body = `${title} body`): Promise<ApiNote> {
  const made: ApiNote = await (await request.post('/api/notes')).json()
  const res = await saveNote(request, made.id, { title, body })
  expect(res.ok()).toBe(true)
  return res.json()
}

/**
 * Playwright's test, plus `anotherDevice()`: opens a page on another Device, a
 * browser context of its own (its own local storage) set up like the test's
 * project. Each one is closed after the test.
 */
export const test = base.extend<{ anotherDevice: () => Promise<Page> }>({
  anotherDevice: async ({ browser }, use, testInfo) => {
    const contexts: BrowserContext[] = []
    await use(async () => {
      const { baseURL, viewport, locale, timezoneId, isMobile, hasTouch, userAgent } = testInfo.project.use
      const context = await browser.newContext({ baseURL, viewport, locale, timezoneId, isMobile, hasTouch, userAgent })
      contexts.push(context)
      return context.newPage()
    })
    for (const context of contexts) await context.close()
  },
})

/** The editor's parts, as someone using the app sees them. */
export function editor(page: Page) {
  const root = page.getByRole('textbox', { name: 'Note' })
  return {
    root,
    title: root.locator('[data-title]'),
    paragraphs: root.locator('p'),
    topBarLabel: page.getByTestId('note-label'),
  }
}

/** The app shell: top bar and notes list (a drawer on phones, a sidebar on wide screens). */
export function shell(page: Page) {
  const list = page.getByRole('navigation', { name: 'Notes' })
  // The rows are the buttons in the list itself, not the app menu above it.
  const rows = list.getByRole('list').getByRole('button')
  return {
    menuButton: page.getByRole('button', { name: 'Notes', exact: true }),
    moreButton: page.getByRole('button', { name: 'More' }),
    /** Makes a new Note: ⋯ → New note. */
    newNote: async () => {
      await page.getByRole('button', { name: 'More' }).click()
      await page.getByRole('menuitem', { name: 'New note' }).click()
    },
    list,
    /** The app icon left of the search box, opening the app menu. */
    appMenuButton: list.getByRole('button', { name: 'App menu' }),
    rows,
    /** The row whose label or preview contains `text`. */
    row: (text: string | RegExp) => rows.filter({ hasText: text }),
    /** The highlighted row: the Current note. */
    currentRow: list.locator('[aria-current="true"]'),
  }
}

/** A string unique to this run, so a test can find its own Notes in the shared list. */
export const unique = (prefix: string) => `${prefix} ${Math.random().toString(36).slice(2, 8)}`

/** A made-up word only this test's Notes contain, to search for. */
export const searchWord = () => `zq${Math.random().toString(36).slice(2, 8)}`

/** Resolves once an autosave containing `text` has been answered by the server. */
export function autosaveOf(page: Page, text: string) {
  return page.waitForResponse(
    (res) =>
      res.request().method() === 'PUT' &&
      /\/api\/notes\/\d+$/.test(new URL(res.url()).pathname) &&
      (res.request().postData() ?? '').includes(text) &&
      res.ok(),
  )
}

/** Opens the notes list, which is behind ☰ on a phone. */
export async function openList(page: Page) {
  const app = shell(page)
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  return app
}

/** Opens the app menu, opening the drawer first on phones. */
export async function openAppMenu(page: Page) {
  await (await openList(page)).appMenuButton.click()
  return page.getByRole('menu', { name: 'App' })
}

/** The tab comes back to the foreground, as when someone switches back to it. */
export async function regainFocus(page: Page) {
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

/** Types `text` at the end of the Note's body and waits for it to be autosaved. */
export async function typeAndSave(page: Page, text: string) {
  await editor(page).paragraphs.last().click()
  await page.keyboard.press('End')
  const saved = autosaveOf(page, text)
  await page.keyboard.type(text)
  await saved
}
