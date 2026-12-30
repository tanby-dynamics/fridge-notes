// Pin (#76): the ⋯ menu's "Pin to top" keeps a Note at the top of the notes
// list, above Notes created after it, until "Unpin". It acts at once, with no
// dialog, and the Device stays on the Note. Archiving a Pinned note unpins it
// (#77), and an Archived note's ⋯ menu has no Pin to top.
import { expect, type Page } from '@playwright/test'
import { autosaveOf, editor, noteTitled, openAppMenu, openList, resetLatestNote, searchWord, shell, test, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

function pinning(page: Page) {
  const list = page.getByRole('navigation', { name: 'Notes' })
  return {
    menu: page.getByRole('menu', { name: 'Note actions' }),
    pinItem: page.getByRole('menuitem', { name: 'Pin to top', exact: true }),
    unpinItem: page.getByRole('menuitem', { name: 'Unpin', exact: true }),
    message: page.getByRole('status').filter({ hasText: /^(Pinned|Unpinned) / }),
    /** The divider after the last Pinned note. */
    divider: list.getByRole('separator'),
  }
}

test('Pin to top keeps a Note above newer ones until it is unpinned', async ({ page, request }) => {
  const tag = searchWord()
  const pinned = unique(`Wi-Fi ${tag}`)
  await noteTitled(request, pinned, 'password')

  await page.goto('/')
  const note = editor(page)
  const app = shell(page)
  const pins = pinning(page)
  await expect(note.title).toHaveText(pinned)

  // Just before Archive, with an icon. Typing still waiting is saved first.
  await note.paragraphs.last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  await app.moreButton.click()
  const labels = await pins.menu.getByRole('menuitem').allTextContents()
  expect(labels.indexOf('Archive') - labels.indexOf('Pin to top')).toBe(1)
  await expect(pins.pinItem.locator('svg')).toHaveCount(1)
  await pins.pinItem.click()

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(pins.message).toHaveText(`Pinned ${pinned}.`)
  await expect(note.title).toHaveText(pinned)
  const saved = await (await request.get('/api/notes/latest')).json()
  expect(saved).toMatchObject({ title: pinned, body: 'password typed', pinned: true })

  // A newer Note goes below it.
  await app.newNote()
  await expect(note.title).toHaveText('')
  const newer = unique(`Shopping ${tag}`)
  // The cursor is already in the new Note's Title.
  const newerSaved = autosaveOf(page, newer)
  await page.keyboard.type(newer)
  await newerSaved
  await openList(page)
  await expect(app.rows.first()).toContainText(pinned)
  await expect(app.rows.first().getByRole('img', { name: 'Pinned' })).toHaveCount(1)
  await expect(app.row(newer)).toHaveCount(1)
  await expect(app.row(newer).getByRole('img', { name: 'Pinned' })).toHaveCount(0)
  await expect(pins.divider).toHaveCount(1)

  // Back on it, the menu says Unpin.
  await app.row(pinned).click()
  await expect(note.title).toHaveText(pinned)
  await app.moreButton.click()
  await expect(pins.pinItem).toHaveCount(0)
  await pins.unpinItem.click()

  await expect(pins.message).toHaveText(`Unpinned ${pinned}.`)
  await expect(note.title).toHaveText(pinned)
  await openList(page)
  await expect(app.rows.first()).toContainText(newer)
  await expect(app.row(pinned).getByRole('img', { name: 'Pinned' })).toHaveCount(0)
  await expect(pins.divider).toHaveCount(0)
})

test('archiving a Pinned note unpins it: unarchived, it is back among the ordinary Notes', async ({ page, request }) => {
  const tag = searchWord()
  const pinned = unique(`Bin days ${tag}`)
  const newer = unique(`Shopping ${tag}`)
  const shown = await noteTitled(request, pinned, 'Tuesday')
  await noteTitled(request, newer)
  expect((await request.post(`/api/notes/${shown.id}/pin`)).ok()).toBe(true)

  await page.goto('/')
  const note = editor(page)
  const app = await openList(page)
  const pins = pinning(page)
  await expect(app.row(pinned).getByRole('img', { name: 'Pinned' })).toHaveCount(1)
  await app.row(pinned).click()
  await expect(note.title).toHaveText(pinned)
  await app.moreButton.click()
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()
  await expect(note.title).not.toHaveText(pinned)

  // Shown again, archived: the ⋯ menu leaves Pin to top out, rather than disabling it.
  const showArchived = (await openAppMenu(page)).getByRole('menuitemcheckbox', { name: 'Show archived notes' })
  await showArchived.click()
  await expect(showArchived).toHaveAttribute('aria-checked', 'true')
  await app.appMenuButton.click()
  await expect(app.row(pinned).getByRole('img', { name: 'Pinned' })).toHaveCount(0)
  await app.row(pinned).click()
  await expect(note.title).toHaveText(pinned)
  await app.moreButton.click()
  await expect(pins.menu).toBeVisible()
  await expect(pins.pinItem).toHaveCount(0)
  await expect(pins.unpinItem).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Unarchive', exact: true }).click()

  // Unpinned, in its creation-date place below the newer Note.
  await expect(page.getByRole('status').filter({ hasText: /^Unarchived / })).toHaveText(`Unarchived ${pinned}.`)
  expect(await (await request.get(`/api/notes/${shown.id}`)).json()).toMatchObject({ archived: false, pinned: false })
  await openList(page)
  await expect(app.row(pinned).getByRole('img', { name: 'Pinned' })).toHaveCount(0)
  await expect.poll(() => app.row(tag).getByTestId('row-label').allTextContents()).toEqual([newer, pinned])
  // And it can be pinned again.
  if (await app.menuButton.isVisible()) await page.keyboard.press('Escape')
  await app.moreButton.click()
  await expect(pins.pinItem).toHaveCount(1)
  await expect(pins.unpinItem).toHaveCount(0)
})