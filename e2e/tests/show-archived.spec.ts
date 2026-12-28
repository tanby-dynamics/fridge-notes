// Show archived notes (#50): a toggle switch in the app menu, above Dark mode.
// While it's on, the notes list and search take in Archived notes, each marked
// with the archive-box icon. It isn't remembered: every page load starts off.
import { expect, type Page } from '@playwright/test'
import { editor, noteTitled, openAppMenu, openList, resetLatestNote, shell, test, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})


/** Opens the app menu, with its Show archived notes switch. */
async function openSwitch(page: Page) {
  const menu = await openAppMenu(page)
  return { menu, toggle: menu.getByRole('menuitemcheckbox', { name: 'Show archived notes' }) }
}

/** The rows carrying `tag`, by label, in list order. */
async function labelsOf(page: Page, tag: string) {
  return shell(page).row(tag).getByTestId('row-label').allTextContents()
}

const archivedIcon = (row: ReturnType<Page['locator']>) => row.getByRole('img', { name: 'Archived' })

test('the switch sits above Dark mode, stays open when flipped, and shows Archived notes with their icon', async ({
  page,
  request,
}) => {
  const tag = `zs${Math.random().toString(36).slice(2, 8)}`
  const older = unique(`Older ${tag}`)
  const archived = unique(`Archived ${tag}`)
  const newer = unique(`Newer ${tag}`)
  await noteTitled(request, older)
  const put = await noteTitled(request, archived)
  await noteTitled(request, newer)
  await request.post(`/api/notes/${put.id}/archive`)

  await page.goto('/')
  const app = shell(page)
  const { menu, toggle } = await openSwitch(page)

  // Show archived notes, a separator, then Dark mode, the switch styled like it.
  const items = menu.locator('[role="menuitemcheckbox"], [role="separator"], [role="menuitem"]')
  const roles = await items.evaluateAll((els) => els.map((e) => `${e.getAttribute('role')}:${e.textContent}`))
  expect(roles.slice(0, 3)).toEqual([
    'menuitemcheckbox:Show archived notes',
    'separator:',
    'menuitemcheckbox:Dark mode',
  ])
  const darkMode = menu.getByRole('menuitemcheckbox', { name: 'Dark mode' })
  expect(await toggle.getAttribute('class')).toBe(await darkMode.getAttribute('class'))
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await labelsOf(page, tag)).toEqual([newer, older])

  await toggle.click()

  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(menu).toBeVisible()
  await expect.poll(() => labelsOf(page, tag)).toEqual([newer, archived, older])
  await expect(archivedIcon(app.row(archived))).toHaveCount(1)
  await expect(archivedIcon(app.row(newer))).toHaveCount(0)
  await expect(archivedIcon(app.row(older))).toHaveCount(0)

  // The same icon as the ⋯ menu's Archive item.
  const rowIcon = await archivedIcon(app.row(archived)).locator('svg').innerHTML()
  await app.appMenuButton.click()
  await expect(menu).toBeHidden()
  if (await app.menuButton.isVisible()) await page.keyboard.press('Escape')
  await app.moreButton.click()
  const menuIcon = await page.getByRole('menuitem', { name: 'Archive', exact: true }).locator('svg').innerHTML()
  expect(rowIcon).toBe(menuIcon)
})

test('search follows the switch, and opening an Archived note makes it the Current note', async ({
  page,
  request,
}) => {
  const tag = `zs${Math.random().toString(36).slice(2, 8)}`
  const kept = unique(`Kept ${tag}`)
  const archived = unique(`Archived ${tag}`)
  await noteTitled(request, kept)
  const put = await noteTitled(request, archived, 'put away for later')
  await request.post(`/api/notes/${put.id}/archive`)

  await page.goto('/')
  const app = shell(page)
  const { toggle } = await openSwitch(page)
  const search = app.list.getByRole('searchbox', { name: 'Search notes' })
  await search.fill(tag)
  await expect.poll(() => labelsOf(page, tag)).toEqual([kept])

  await toggle.click()
  await expect.poll(() => labelsOf(page, tag)).toEqual([archived, kept])
  await expect(archivedIcon(app.row(archived))).toHaveCount(1)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => labelsOf(page, tag)).toEqual([kept])

  await toggle.click()
  await expect.poll(() => labelsOf(page, tag)).toEqual([archived, kept])
  await app.appMenuButton.click()
  await app.row(archived).click()

  await expect(editor(page).title).toHaveText(archived)
  await expect(editor(page).paragraphs).toHaveText(['put away for later'])
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await expect(app.currentRow).toContainText(archived)
})

test('the switch is keyboard operable, and a reload turns it off', async ({ page, request }) => {
  const tag = `zs${Math.random().toString(36).slice(2, 8)}`
  const archived = unique(`Archived ${tag}`)
  const put = await noteTitled(request, archived)
  await noteTitled(request, unique(`Kept ${tag}`))
  await request.post(`/api/notes/${put.id}/archive`)

  await page.goto('/')
  const app = shell(page)
  let { toggle } = await openSwitch(page)
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(app.row(archived)).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(app.row(archived)).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(app.row(archived)).toHaveCount(1)

  await page.reload()
  ;({ toggle } = await openSwitch(page))
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(app.row(archived)).toHaveCount(0)
})

test('with the switch on, archiving and unarchiving the Current note mark and unmark its row', async ({
  page,
  request,
}) => {
  const tag = `zs${Math.random().toString(36).slice(2, 8)}`
  const other = unique(`Other ${tag}`)
  const target = unique(`Current ${tag}`)
  await noteTitled(request, other)
  await noteTitled(request, target)

  await page.goto('/')
  const app = shell(page)
  const note = editor(page)
  await expect(note.title).toHaveText(target)
  const { toggle } = await openSwitch(page)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await app.appMenuButton.click()
  await expect(app.currentRow).toContainText(target)
  await expect(archivedIcon(app.currentRow)).toHaveCount(0)
  // The ⋯ menu is behind the drawer on a phone.
  if (await app.menuButton.isVisible()) await page.keyboard.press('Escape')

  await app.moreButton.click()
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click()

  // Still listed, now marked, and no longer the Current note.
  await expect(note.title).toHaveText(other)
  await openList(page)
  await expect(app.currentRow).toContainText(other)
  await expect(archivedIcon(app.row(target))).toHaveCount(1)
  await expect.poll(() => labelsOf(page, tag)).toEqual([target, other])

  // Opened again, it's highlighted with its mark.
  await app.row(target).click()
  await expect(note.title).toHaveText(target)
  await openList(page)
  await expect(app.currentRow).toContainText(target)
  await expect(archivedIcon(app.currentRow)).toHaveCount(1)
  if (await app.menuButton.isVisible()) await page.keyboard.press('Escape')

  await page.getByRole('note').getByRole('button', { name: 'Unarchive' }).click()

  // Unmarked, and still the highlighted row.
  await openList(page)
  await expect(archivedIcon(app.row(target))).toHaveCount(0)
  await expect(app.currentRow).toContainText(target)
  expect(await labelsOf(page, tag)).toEqual([target, other])
})