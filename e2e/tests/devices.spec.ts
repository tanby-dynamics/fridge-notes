// Each Device (browser context) remembers its own Current note.
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { anotherDevice, editor, resetCurrentNote, shell, unique, type ApiNote } from './support'

const devices: BrowserContext[] = []

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

test.afterEach(async () => {
  while (devices.length) await devices.pop()!.close()
})

/** Makes a Note with a Title through the API. It becomes the Latest edited note. */
async function noteTitled(request: APIRequestContext, title: string): Promise<ApiNote> {
  const made: ApiNote = await (await request.post('/api/notes')).json()
  const res = await request.put(`/api/notes/${made.id}`, { data: { title, body: `${title} body` } })
  expect(res.ok()).toBe(true)
  return res.json()
}

/** Opens a Note from the notes list (behind ☰ on a phone). */
async function openFromList(page: Page, title: string) {
  const app = shell(page)
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await app.row(title).click()
  await expect(editor(page).title).toHaveText(title)
}

test('two Devices that open different Notes each still show their own after a reload', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const kitchen = unique('Kitchen')
  const hallway = unique('Hallway')
  await noteTitled(request, kitchen)
  await noteTitled(request, hallway)
  const context = await anotherDevice(browser, testInfo)
  devices.push(context)
  const other = await context.newPage()
  // Neither Device asks the server to change a shared Current note.
  const sharedCurrent: string[] = []
  for (const p of [page, other])
    p.on('request', (r) => {
      if (new URL(r.url()).pathname === '/api/current') sharedCurrent.push(`${r.method()} ${r.url()}`)
    })

  await page.goto('/')
  await openFromList(page, kitchen)
  await other.goto('/')
  await openFromList(other, hallway)

  await page.reload()
  await other.reload()

  await expect(editor(page).title).toHaveText(kitchen)
  await expect(editor(other).title).toHaveText(hallway)
  expect(sharedCurrent).toEqual([])
})

test('a Device with nothing remembered opens the Latest edited note, and keeps it after a later edit elsewhere', async ({
  page,
  request,
}) => {
  const first = unique('Edited first')
  const later = unique('Edited later')
  const shown = await noteTitled(request, first)

  await page.goto('/')
  await expect(editor(page).title).toHaveText(first)

  // Someone elsewhere edits another Note, which becomes the Latest edited note.
  const elsewhere = await noteTitled(request, later)
  await request.put(`/api/notes/${elsewhere.id}`, { data: { title: later, body: 'edited again' } })
  await page.reload()

  await expect(editor(page).title).toHaveText(first)
  expect(shown.id).not.toBe(elsewhere.id)
})

test('a Device whose remembered Note was deleted elsewhere opens the Latest edited note on load, with no message', async ({
  page,
  request,
}) => {
  const doomed = unique('Deleted elsewhere')
  const latest = unique('Latest edited')
  const gone = await noteTitled(request, doomed)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(doomed)

  expect((await request.delete(`/api/notes/${gone.id}`)).ok()).toBe(true)
  await noteTitled(request, latest)
  await page.reload()

  await expect(editor(page).title).toHaveText(latest)
  await expect(page.getByRole('status')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // And it's remembered from then on.
  await noteTitled(request, unique('Edited after'))
  await page.reload()
  await expect(editor(page).title).toHaveText(latest)
})

test('New note on one Device doesn\u2019t change what another Device opens to', async ({ page, browser, request }, testInfo) => {
  const shared = unique('Both open this')
  await noteTitled(request, shared)
  const context = await anotherDevice(browser, testInfo)
  devices.push(context)
  const other = await context.newPage()
  await other.goto('/')
  await expect(editor(other).title).toHaveText(shared)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(shared)

  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/notes'))
  await shell(page).newNote()
  await created
  await other.reload()

  await expect(editor(other).title).toHaveText(shared)
  await page.reload()
  await expect(editor(page).title).toHaveText('')
})
