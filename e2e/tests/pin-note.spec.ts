// Pin (#76): the ⋯ menu's "Pin to top" keeps a Note at the top of the notes
// list, above Notes created after it, until "Unpin". It acts at once, with no
// dialog, and the Device stays on the Note. Archiving a Pinned note unpins it
// (#77), and an Archived note's ⋯ menu has no Pin to top.
import { expect, type Page } from '@playwright/test'
import { autosaveOf, editor, noteTitled, openAppMenu, openList, regainFocus, resetLatestNote, searchWord, shell, test, unique, unpinAll } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

// Specs share one server: a Note left pinned would come first in their lists.
test.afterEach(async ({ request }) => {
  await unpinAll(request)
})

function pinning(page: Page) {
  const list = page.getByRole('navigation', { name: 'Notes' })
  return {
    menu: page.getByRole('menu', { name: 'Note actions' }),
    pinItem: page.getByRole('menuitem', { name: 'Pin to top', exact: true }),
    unpinItem: page.getByRole('menuitem', { name: 'Unpin', exact: true }),
    message: page.getByRole('status').filter({ hasText: /^(Pinned|Unpinned) / }),
    /** The pin after the Note's label in the top bar. */
    topBarPin: page.getByRole('banner').getByRole('img', { name: 'Pinned' }),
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
  await expect(pins.topBarPin).toHaveCount(0)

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
  await expect(pins.topBarPin).toBeVisible()
  await expect(note.title).toHaveText(pinned)
  const saved = await (await request.get('/api/notes/latest')).json()
  expect(saved).toMatchObject({ title: pinned, body: 'password typed', pinned: true })

  // A newer Note goes below it.
  await app.newNote()
  await expect(note.title).toHaveText('')
  await expect(pins.topBarPin).toHaveCount(0)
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

  // Back on it, the top bar has the pin and the menu says Unpin.
  await app.row(pinned).click()
  await expect(note.title).toHaveText(pinned)
  await expect(pins.topBarPin).toBeVisible()
  await app.moreButton.click()
  await expect(pins.pinItem).toHaveCount(0)
  await pins.unpinItem.click()

  await expect(pins.message).toHaveText(`Unpinned ${pinned}.`)
  await expect(pins.topBarPin).toHaveCount(0)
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

test('the top bar and ⋯ menu follow a pin changed on another Device at the next focus check', async ({ page, request }) => {
  const title = unique('Pinned elsewhere')
  const shown = await noteTitled(request, title)
  /** Another Device changes the Note: what it does is a call to the API here. */
  const elsewhere = async (change: 'pin' | 'unpin' | 'archive' | 'unarchive') =>
    expect((await request.post(`/api/notes/${shown.id}/${change}`)).ok()).toBe(true)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(title)
  const app = shell(page)
  const pins = pinning(page)
  // Left open, the menu changes as the focus check's answer comes in.
  await app.moreButton.click()
  await expect(pins.pinItem).toBeVisible()

  await elsewhere('pin')
  await regainFocus(page)
  await expect(pins.unpinItem).toBeVisible()
  await expect(pins.pinItem).toHaveCount(0)
  await expect(pins.topBarPin).toBeVisible()

  await elsewhere('unpin')
  await regainFocus(page)
  await expect(pins.pinItem).toBeVisible()
  await expect(pins.topBarPin).toHaveCount(0)
  await expect(pins.unpinItem).toHaveCount(0)

  // Archived and unarchived between two checks, a Pinned note is unpinned.
  await elsewhere('pin')
  await regainFocus(page)
  await expect(pins.unpinItem).toBeVisible()
  await elsewhere('archive')
  await elsewhere('unarchive')
  await regainFocus(page)
  await expect(pins.pinItem).toBeVisible()

  // An Archived note unarchived and pinned between two checks is pinned.
  await elsewhere('archive')
  await regainFocus(page)
  await expect(page.getByRole('menuitem', { name: 'Unarchive', exact: true })).toBeVisible()
  await expect(pins.pinItem).toHaveCount(0)
  await elsewhere('unarchive')
  await elsewhere('pin')
  await regainFocus(page)
  await expect(pins.unpinItem).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Archive', exact: true })).toBeVisible()
})

test('the top bar’s pin sits just after the label, and a long label is cut short before it', async ({ page, request }) => {
  const pinnedNote = async (title: string) => {
    const { id } = await noteTitled(request, title)
    expect((await request.post(`/api/notes/${id}/pin`)).ok()).toBe(true)
    await page.goto('/')
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await expect(editor(page).title).toHaveText(title)
  }
  const pins = pinning(page)
  /** The gap from the end of the label to the pin. */
  const gap = async () => {
    const label = (await editor(page).topBarLabel.boundingBox())!
    return (await pins.topBarPin.boundingBox())!.x - (label.x + label.width)
  }

  for (const title of [unique('Bins'), unique('A very long title '.repeat(20).trim())]) {
    await pinnedNote(title)
    await expect(pins.topBarPin).toBeInViewport({ ratio: 1 })
    const between = await gap()
    expect(between).toBeGreaterThanOrEqual(0)
    expect(between).toBeLessThan(12)
    const pin = (await pins.topBarPin.boundingBox())!
    expect(pin.x + pin.width).toBeLessThanOrEqual((await shell(page).moreButton.boundingBox())!.x)
  }
})

test('a focus check that began before a Pin here doesn’t undo it in the ⋯ menu', async ({ page, request }) => {
  const title = unique('Pinned here')
  const shown = await noteTitled(request, title)
  await page.goto('/')
  await expect(editor(page).title).toHaveText(title)
  const app = shell(page)
  const pins = pinning(page)
  // The focus check reads the Note while it's still unpinned, but its answer arrives late.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  let read!: () => void
  const wasRead = new Promise<void>((resolve) => (read = resolve))
  await page.route(`**/api/notes/${shown.id}`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    read()
    await held
    await route.fulfill({ response })
  })
  await regainFocus(page)
  await wasRead

  await app.moreButton.click()
  await pins.pinItem.click()
  await expect(pins.message).toHaveText(`Pinned ${title}.`)
  const late = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().endsWith(`/api/notes/${shown.id}`))
  release()
  await late

  // Give the late answer its chance to land before checking it didn't.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)))
  await app.moreButton.click()
  await expect(pins.unpinItem).toBeVisible()
  await expect(pins.pinItem).toHaveCount(0)
})
