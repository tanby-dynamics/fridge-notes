import { expect, type APIRequestContext, type Page } from '@playwright/test'

export interface ApiNote {
  id: number
  title: string | null
  body: string
  createdAt: string
  revision: number
}

/** Empties the Current note through the API, so each test starts from a blank Note. */
export async function resetCurrentNote(request: APIRequestContext): Promise<ApiNote> {
  const current: ApiNote = await (await request.get('/api/current')).json()
  const res = await request.put(`/api/notes/${current.id}`, { data: { title: null, body: '' } })
  expect(res.ok()).toBe(true)
  return res.json()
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
