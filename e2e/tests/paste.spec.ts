import { expect, test, type Page } from '@playwright/test'
import { autosaveOf, editor, resetCurrentNote } from './support'

test.beforeEach(async ({ request }) => {
  await resetCurrentNote(request)
})

/** Pastes clipboard HTML (and its plain-text version) where the cursor is, as a browser paste does. */
async function pasteHtml(page: Page, html: string, text: string) {
  await page.evaluate(
    ([html, text]) => {
      const data = new DataTransfer()
      data.setData('text/html', html)
      data.setData('text/plain', text)
      document.activeElement!.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    },
    [html, text],
  )
}

const RECIPE = 'https://example.org/recipe'

test('pasted formatted HTML becomes plain paragraphs, with a labelled link as "label (URL)" and a Link', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.type('Dinner')
  await page.keyboard.press('Enter')

  const saved = autosaveOf(page, 'cell 2')
  await pasteHtml(
    page,
    `<h2>Tonight</h2>
<p><b>Bold</b>, <i>italic</i> and <span style="color:red">red</span>: try <a href="${RECIPE}">the recipe</a>.</p>
<ul><li>eggs</li><li>milk</li></ul>
<img src="https://example.org/web-image.jpg" alt="an image from a web page">
<table><tr><td>cell 1</td><td>cell 2</td></tr></table>`,
    'Tonight\nBold, italic and red: try the recipe.\neggs\nmilk\ncell 1 cell 2',
  )
  await saved

  const lines = ['Tonight', `Bold, italic and red: try the recipe (${RECIPE}).`, '- eggs', '- milk', 'cell 1 | cell 2']
  // The list's items are list items, their markers shown as bullets.
  await expect(note.paragraphs).toHaveText(lines.map((line) => line.replace(/^- /, '')))
  await expect(note.root.locator('p.note-list-item')).toHaveText(['eggs', 'milk'])
  // No formatting or images came along.
  await expect(note.root.locator('b, i, span[style], h2, ul, li, img, table')).toHaveCount(0)
  // The URL is a visible, clickable Link.
  await expect(note.root.getByRole('link')).toHaveCount(1)
  await expect(note.root.getByRole('link', { name: RECIPE })).toHaveAttribute('href', RECIPE)

  const current = await (await request.get('/api/current')).json()
  expect(current.title).toBe('Dinner')
  expect(current.body).toBe(lines.join('\n'))
})

test('a paste in the middle of a line joins its first and last lines to the text around it', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await page.keyboard.press('Enter')
  // Leaves the cursor between "before " and "after".
  await page.keyboard.type('after')
  await page.keyboard.press('Home')
  await page.keyboard.type('before ')
  await expect(note.paragraphs).toHaveText(['before after'])
  await pasteHtml(page, '<p><b>one</b></p><p><i>two</i> </p>', 'one\ntwo ')

  await expect(note.paragraphs).toHaveText(['before one', 'twoafter'])
})

test('a paste into the Title puts its first line in the Title and the rest in the body', async ({ page }) => {
  await page.goto('/')
  const note = editor(page)

  await note.title.click()
  await pasteHtml(page, `<h1>Recipe</h1><p>see <a href="${RECIPE}">it</a></p>`, 'Recipe\nsee it')

  await expect(note.title).toHaveText('Recipe')
  // The empty Note's one body paragraph stays after the pasted line.
  await expect(note.paragraphs).toHaveText([`see it (${RECIPE})`, ''])
  await expect(note.root.getByRole('link', { name: RECIPE })).toHaveCount(1)
})
