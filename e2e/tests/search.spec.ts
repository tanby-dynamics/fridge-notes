import { expect, test } from '@playwright/test'
import { editor, resetCurrentNote, shell } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

/** A made-up word only this test's Notes contain. */
const word = () => `zq${Math.random().toString(36).slice(2, 8)}`

test('the search box filters the list in place, highlights matches, and opens a result as the Current note', async ({
  page,
  request,
}) => {
  const tag = word()
  const listTitle = `Shopping ${tag}`
  const shopping = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${shopping.id}`, { data: { title: listTitle, body: `bread\nmilk and eggs ${tag}` } })
  const otherTitle = `Milk rota ${tag}`
  const other = await (await request.post('/api/notes')).json()
  await request.put(`/api/notes/${other.id}`, { data: { title: otherTitle, body: 'whose turn it is' } })
  // Opening the app lands on the last Note created; open the shopping list through search.
  await page.goto('/')
  const app = shell(page)
  const note = editor(page)
  await expect(note.title).toHaveText(otherTitle)
  if (await app.menuButton.isVisible()) await app.menuButton.click()

  const search = app.list.getByRole('searchbox', { name: 'Search notes' })
  await search.fill(`${tag} mil egg`)

  await expect(app.rows).toHaveCount(1)
  const row = app.row(listTitle)
  await expect(row.locator('mark')).toHaveText(['milk', 'eggs', tag])

  await search.fill(`${tag} mil`)
  await expect(app.rows).toHaveCount(2)
  await expect(app.rows.nth(0)).toContainText(otherTitle)
  await expect(app.rows.nth(1)).toContainText(listTitle)

  await row.click()

  await expect(note.title).toHaveText(listTitle)
  await expect(note.topBarLabel).toHaveText(listTitle)
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await expect(app.currentRow).toContainText(listTitle)
  // It's this Device's Current note now.
  await page.reload()
  await expect(note.title).toHaveText(listTitle)
})

test('a search with no matches says so, and clearing it brings the whole list back', async ({ page }) => {
  await page.goto('/')
  const app = shell(page)
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await expect(app.rows.first()).toBeVisible()
  const everything = await app.rows.count()

  const search = app.list.getByRole('searchbox', { name: 'Search notes' })
  await search.fill(word())

  await expect(app.list.getByText('No notes match')).toBeVisible()
  await expect(app.rows).toHaveCount(0)

  await search.fill('')
  await expect(app.list.getByText('No notes match')).toBeHidden()
  await expect(app.rows).toHaveCount(everything)
})
