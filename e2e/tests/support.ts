import { expect, type APIRequestContext, type Browser, type Page, type TestInfo } from '@playwright/test'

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
 * Empties the Latest edited note through the API, so each test starts from a
 * blank Note. Each test's page is a fresh Device, which opens to that Note.
 */
export async function resetCurrentNote(request: APIRequestContext): Promise<ApiNote> {
  const latest = await latestNote(request)
  const res = await request.put(`/api/notes/${latest.id}`, { data: { title: null, body: '' } })
  expect(res.ok()).toBe(true)
  return res.json()
}

/**
 * Another Device: a browser context of its own (its own local storage), set up
 * like the test's project. The caller closes it.
 */
export async function anotherDevice(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport, locale, timezoneId, isMobile, hasTouch, userAgent } = testInfo.project.use
  return browser.newContext({ baseURL, viewport, locale, timezoneId, isMobile, hasTouch, userAgent })
}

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
    /** The app icon left of the search box, opening the theme choice. */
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
