import { expect, test, type Locator } from '@playwright/test'
import { autosaveOf, editor, latestNote, resetLatestNote } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

const fontSize = (el: Locator) => el.evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize))

test('lines typed with "# " and "## " become headings, their hashes still showing', async ({ page, request }) => {
  await page.goto('/')
  const note = editor(page)
  const heading = (name: string, level: number) => note.root.getByRole('heading', { name, level, exact: true })

  await note.title.click()
  await page.keyboard.type('Shopping')
  await page.keyboard.press('Enter')
  await page.keyboard.type('# Food')
  await page.keyboard.press('Enter')
  await page.keyboard.type('## Fruit')
  await page.keyboard.press('Enter')
  const saved = autosaveOf(page, 'apples')
  await page.keyboard.type('apples')
  await saved

  await expect(note.paragraphs).toHaveText(['# Food', '## Fruit', 'apples'])
  await expect(heading('# Food', 2)).toBeVisible()
  await expect(heading('## Fruit', 3)).toBeVisible()
  // Enter after a heading starts ordinary text.
  await expect(note.paragraphs.nth(2)).not.toHaveAttribute('role', 'heading')
  expect((await latestNote(request)).body).toBe('# Food\n## Fruit\napples')

  // Title > H1 > H2 > text.
  const sizes = [await fontSize(note.title)]
  for (const i of [0, 1, 2]) sizes.push(await fontSize(note.paragraphs.nth(i)))
  expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => b - a))

  await page.reload()
  await expect(heading('# Food', 2)).toBeVisible()
  await expect(heading('## Fruit', 3)).toBeVisible()
})

test('a heading whose hashes are deleted is ordinary text again', async ({ page, request }) => {
  const { id } = await latestNote(request)
  await request.put(`/api/notes/${id}`, { data: { title: null, body: '# Food' } })
  await page.goto('/')
  const line = editor(page).paragraphs.first()
  await expect(line).toHaveAttribute('role', 'heading')

  await line.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Delete')
  await expect(line).toHaveText('Food')
  await expect(line).not.toHaveAttribute('role', 'heading')
})

test('headings go down to six hashes, each smaller than the last, and seven is ordinary text', async ({ page, request }) => {
  const { id } = await latestNote(request)
  const lines = [1, 2, 3, 4, 5, 6, 7].map((n) => `${'#'.repeat(n)} line`)
  await request.put(`/api/notes/${id}`, { data: { title: 'Levels', body: lines.join('\n') } })
  await page.goto('/')
  const { root, paragraphs } = editor(page)

  await expect(paragraphs).toHaveText(lines)
  // The six, and the Title.
  await expect(root.getByRole('heading')).toHaveCount(7)
  await expect(paragraphs.nth(6)).not.toHaveAttribute('role', 'heading')
  const sizes: number[] = []
  for (let i = 0; i < 6; i++) sizes.push(await fontSize(paragraphs.nth(i)))
  expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => b - a))
})
