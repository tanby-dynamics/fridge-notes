import { expect, test } from '@playwright/test'
import { autosaveOf, editor, resetCurrentNote, shell, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

test('on a phone: open the drawer, create a second Note, switch back to the first, and reload onto it', async ({
  page,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'the drawer is the phone layout')
  const first = unique('First')
  const second = unique('Second')
  const current = await (await request.get('/api/current')).json()
  await request.put(`/api/notes/${current.id}`, { data: { title: first, body: 'the first body' } })

  await page.goto('/')
  const app = shell(page)
  const note = editor(page)
  await expect(app.list).toBeHidden()

  await app.menuButton.click()
  await expect(app.list).toBeVisible()
  await expect(app.currentRow).toContainText(first)
  await expect(app.row(first)).toContainText('the first body')
  await page.keyboard.press('Escape')
  await expect(app.list).toBeHidden()

  await app.newButton.click()
  await expect(note.title).toHaveText('')
  // The cursor is already in the new Note's Title.
  const saved = autosaveOf(page, second)
  await page.keyboard.type(second)
  await saved
  await expect(note.topBarLabel).toHaveText(second)

  await app.menuButton.click()
  await expect(app.rows.nth(0)).toContainText(second)
  await expect(app.currentRow).toContainText(second)
  await app.row(first).click()
  await expect(app.list).toBeHidden()
  await expect(note.title).toHaveText(first)
  await expect(note.topBarLabel).toHaveText(first)

  await page.reload()

  await expect(note.title).toHaveText(first)
  await expect(note.paragraphs).toHaveText(['the first body'])
})

test('on a wide screen: the list is a sidebar, with no ☰, and the Current note is highlighted', async ({
  page,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the sidebar is the wide-screen layout')
  const older = unique('Older')
  const current = await (await request.get('/api/current')).json()
  await request.put(`/api/notes/${current.id}`, { data: { title: older, body: '' } })
  const newer = unique('Newer')
  const created = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${created.id}`, { data: { title: newer, body: 'newer body' } })

  await page.goto('/')
  const app = shell(page)

  await expect(app.list).toBeVisible()
  await expect(app.menuButton).toBeHidden()
  await expect(app.currentRow).toHaveCount(1)
  await expect(app.currentRow).toContainText(newer)
  await expect(app.rows.nth(0)).toContainText(newer)
  await expect(app.rows.nth(1)).toContainText(older)
  await expect(app.row(older)).toContainText('No text')

  await app.row(older).click()

  await expect(app.currentRow).toContainText(older)
  await expect(editor(page).title).toHaveText(older)
  expect((await (await request.get('/api/current')).json()).id).toBe(current.id)
})

test('an untitled Note shows its creation date in the list and in the top bar', async ({ page, request }) => {
  const current = await resetCurrentNote(request)
  await page.goto('/')
  const app = shell(page)
  const note = editor(page)

  // en-AU in UTC (playwright.config.ts), for example "Wed, 23 Dec 2026, 10:30 am".
  const created = new Date(current.createdAt)
  const label = new RegExp(
    `^\\w{3}, ${created.getUTCDate()} \\w{3} ${created.getUTCFullYear()}, \\d{1,2}:\\d{2}\\s?[ap]m$`,
  )
  await expect(note.topBarLabel).toHaveText(label)

  // On a phone the list is behind ☰.
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await expect(app.currentRow.getByTestId('row-label')).toHaveText(label)
})

test('✎ New puts the cursor in an empty Note, which is what opens on reload', async ({ page, request }) => {
  const before = unique('Before')
  const current = await (await request.get('/api/current')).json()
  await request.put(`/api/notes/${current.id}`, { data: { title: before, body: 'the old body' } })
  await page.goto('/')
  const app = shell(page)
  const note = editor(page)
  await expect(note.title).toHaveText(before)
  // A slow network: the typing below all happens before the server has made the Note.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/notes', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.fallback()
  })

  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/notes'))
  const title = unique('Typed straight away')
  const saved = autosaveOf(page, title)
  // Type at once, as someone would, without waiting for the server to make the Note.
  await app.newButton.click()
  await page.keyboard.type(title)
  await expect(note.title).toHaveText(title)
  await expect(note.paragraphs).toHaveText([''])
  release()
  const { id } = await (await created).json()
  await saved

  await page.reload()
  await expect(note.title).toHaveText(title)
  expect((await (await request.get('/api/current')).json()).id).toBe(id)
  // Nothing typed went into the Note that was showing before.
  expect((await (await request.get(`/api/notes/${current.id}`)).json()).title).toBe(before)
})
test('typing in a ✎ New Note is kept when another Note is opened before the server has made it', async ({ page, request }) => {
  const other = unique('Other')
  const otherNote = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${otherNote.id}`, { data: { title: other, body: 'opened next' } })
  await page.goto('/')
  const app = shell(page)
  const note = editor(page)
  await expect(note.title).toHaveText(other)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/notes', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.fallback()
  })

  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/notes'))
  const title = unique('Typed then left')
  await app.newButton.click()
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  await page.keyboard.type('the first line')
  // Off to another Note while the server is still making this one.
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await app.row(other).click()
  release()
  const { id } = await (await created).json()

  await expect(note.title).toHaveText(other)
  await expect
    .poll(async () => (await (await request.get(`/api/notes/${id}`)).json()) as { title: string; body: string })
    .toMatchObject({ title, body: 'the first line' })
  expect((await (await request.get('/api/current')).json()).id).toBe(otherNote.id)
})

test('typing in a ✎ New Note is kept when ✎ New is pressed again before the server has made the first', async ({ page, request }) => {
  await page.goto('/')
  const app = shell(page)
  const note = editor(page)
  await expect(note.root).toBeVisible()
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/notes', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.fallback()
  })

  const posts: Array<Promise<{ id: number }>> = []
  page.on('response', (r) => {
    if (r.request().method() === 'POST' && r.url().endsWith('/api/notes')) posts.push(r.json())
  })
  const first = unique('First new')
  const second = unique('Second new')
  await app.newButton.click()
  await page.keyboard.type(first)
  await app.newButton.click()
  await page.keyboard.type(second)
  release()

  await expect.poll(() => posts.length).toBe(2)
  const ids = (await Promise.all(posts)).map((n) => n.id)
  const titles = async () => Promise.all(ids.map(async (id) => (await (await request.get(`/api/notes/${id}`)).json()).title))
  await expect.poll(titles).toEqual(expect.arrayContaining([first, second]))
  await expect(note.title).toHaveText(second)
  // The second is the Current note: the first's save didn't take that from it.
  const current = (await (await request.get('/api/current')).json()).title
  expect(current).toBe(second)
})
