// An Archived note on screen (#51): a notice above its Title says so and offers
// Unarchive, as does the ⋯ menu in Archive's place. The Note stays editable, a
// Device whose Current note was archived keeps showing it, and archiving or
// unarchiving elsewhere shows or hides the notice at the next focus check.
import { expect, type Page } from '@playwright/test'
import { editor, latestNote, noteTitled, openList, regainFocus, resetLatestNote, shell, test, typeAndSave, unique } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

function archivedNote(page: Page) {
  // A plain note, not a live region: it isn't news on every load, and it isn't a toast.
  const notice = page.getByRole('note').filter({ hasText: 'This note has been archived.' })
  return {
    notice,
    noticeUnarchive: notice.getByRole('button', { name: 'Unarchive' }),
    menu: page.getByRole('menu', { name: 'Note actions' }),
    unarchiveItem: page.getByRole('menuitem', { name: 'Unarchive', exact: true }),
    archiveItem: page.getByRole('menuitem', { name: 'Archive', exact: true }),
    message: page.getByRole('status').filter({ hasText: /^Unarchived / }),
    updatedElsewhere: page.getByRole('status').filter({ hasText: /updated with changes from another device/i }),
  }
}




test('a remembered Current note archived elsewhere is still shown after a reload, with the notice; Unarchive from the notice puts it back in its place', async ({
  page,
  request,
}) => {
  const before = unique('Created before')
  const target = unique('Put away')
  const after = unique('Created after')
  await noteTitled(request, before)
  const shown = await noteTitled(request, target, 'the boiler settings')
  const newest = await noteTitled(request, after)

  // This Device makes it its Current note; another Device then archives it.
  await page.goto('/')
  const note = editor(page)
  const archived = archivedNote(page)
  const app = await openList(page)
  await app.row(target).click()
  await expect(note.title).toHaveText(target)
  await expect(archived.notice).toHaveCount(0)
  expect((await request.post(`/api/notes/${shown.id}/archive`)).ok()).toBe(true)

  await page.reload()

  await expect(note.title).toHaveText(target)
  await expect(note.paragraphs).toHaveText(['the boiler settings'])
  await expect(archived.notice).toHaveText('This note has been archived. Unarchive.')
  const noticeBox = (await archived.notice.boundingBox())!
  const titleBox = (await note.title.boundingBox())!
  expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(titleBox.y)

  await archived.noticeUnarchive.click()

  await expect(archived.message).toHaveText(`Unarchived ${target}.`)
  await expect(archived.notice).toHaveCount(0)
  await expect(note.title).toHaveText(target)
  expect(await (await request.get(`/api/notes/${shown.id}`)).json()).toMatchObject({ archived: false })
  // Back in its creation-date place, and not made the Latest edited note.
  await openList(page)
  await expect(app.currentRow).toContainText(target)
  const labels = await app.rows.allTextContents()
  const at = (title: string) => labels.findIndex((l) => l.includes(title))
  expect(at(after)).toBeLessThan(at(target))
  expect(at(target)).toBeLessThan(at(before))
  expect((await latestNote(request)).id).toBe(newest.id)
})

test('on an Archived note the ⋯ menu has Unarchive in Archive’s place, above Delete note; it unarchives and stays', async ({
  page,
  request,
}) => {
  const target = unique('Archived menu')
  const shown = await noteTitled(request, target, 'menu body')
  await page.goto('/')
  const note = editor(page)
  const archived = archivedNote(page)
  await expect(note.title).toHaveText(target)
  await request.post(`/api/notes/${shown.id}/archive`)
  await page.reload()
  await expect(archived.notice).toBeVisible()

  await shell(page).moreButton.click()
  const labels = await archived.menu.getByRole('menuitem').allTextContents()
  expect(labels).not.toContain('Archive')
  expect(labels.indexOf('Delete note') - labels.indexOf('Unarchive')).toBe(1)
  await expect(archived.unarchiveItem.locator('svg')).toHaveCount(1)
  await archived.unarchiveItem.click()

  await expect(archived.message).toHaveText(`Unarchived ${target}.`)
  await expect(archived.notice).toHaveCount(0)
  await expect(note.title).toHaveText(target)
  await expect(note.paragraphs).toHaveText(['menu body'])
  expect(await (await request.get(`/api/notes/${shown.id}`)).json()).toMatchObject({ archived: false })
  // The ordinary Note's menu again.
  await shell(page).moreButton.click()
  await expect(archived.archiveItem).toBeVisible()
  await expect(archived.unarchiveItem).toHaveCount(0)
})

test('archiving and unarchiving elsewhere show and hide the notice at the next focus check, without interrupting editing', async ({
  page,
  request,
}) => {
  const target = unique('Open here')
  const shown = await noteTitled(request, target, 'first line')
  await page.goto('/')
  const note = editor(page)
  const archived = archivedNote(page)
  await expect(note.title).toHaveText(target)
  await typeAndSave(page, ' typed')

  await request.post(`/api/notes/${shown.id}/archive`)
  await regainFocus(page)

  await expect(archived.notice).toBeVisible()
  // Archiving isn't a change to the text.
  await expect(archived.updatedElsewhere).toHaveCount(0)
  // Still editable: typing carries on and saves.
  await typeAndSave(page, ' and more')
  await expect(note.paragraphs).toHaveText(['first line typed and more'])
  expect(await (await request.get(`/api/notes/${shown.id}`)).json()).toMatchObject({
    body: 'first line typed and more',
    archived: true,
  })

  await request.post(`/api/notes/${shown.id}/unarchive`)
  await regainFocus(page)

  await expect(archived.notice).toHaveCount(0)
  await expect(archived.updatedElsewhere).toHaveCount(0)
  await expect(note.title).toHaveText(target)
})

test('a focus check while a save is still on its way still shows the notice', async ({ page, request }) => {
  const target = unique('Saving here')
  const shown = await noteTitled(request, target, 'first line')
  await page.goto('/')
  const note = editor(page)
  const archived = archivedNote(page)
  await expect(note.title).toHaveText(target)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(`**/api/notes/${shown.id}`, async (route) => {
    if (route.request().method() === 'PUT') await held
    await route.fallback()
  })
  const saving = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith(`/api/notes/${shown.id}`))
  await note.paragraphs.last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  await saving

  await request.post(`/api/notes/${shown.id}/archive`)
  await regainFocus(page)

  await expect(archived.notice).toBeVisible()
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok())
  release()
  await saved
  await expect(archived.notice).toBeVisible()
  await expect(archived.updatedElsewhere).toHaveCount(0)
})

test('a focus check that began before an Unarchive here doesn’t bring the notice back', async ({ page, request }) => {
  const target = unique('Unarchived here')
  const shown = await noteTitled(request, target)
  await page.goto('/')
  const note = editor(page)
  const archived = archivedNote(page)
  await expect(note.title).toHaveText(target)
  await request.post(`/api/notes/${shown.id}/archive`)
  await page.reload()
  await expect(archived.notice).toBeVisible()
  // The focus check reads the Note while it's still archived, but its answer arrives late.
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

  await archived.noticeUnarchive.click()
  await expect(archived.message).toHaveText(`Unarchived ${target}.`)
  await expect(archived.notice).toHaveCount(0)
  const late = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().endsWith(`/api/notes/${shown.id}`))
  release()
  await late

  // Give the late answer its chance to land before checking it didn't.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)))
  await expect(archived.notice).toHaveCount(0)
  await expect(note.title).toHaveText(target)
})

test('deleting an Archived note asks first, as for any Note', async ({ page, request }) => {
  const remaining = unique('Still here')
  const doomed = unique('Archived doomed')
  await noteTitled(request, remaining, 'kept')
  const shown = await noteTitled(request, doomed)
  await page.goto('/')
  const note = editor(page)
  await expect(note.title).toHaveText(doomed)
  await request.post(`/api/notes/${shown.id}/archive`)
  await page.reload()
  await expect(archivedNote(page).notice).toBeVisible()

  await shell(page).moreButton.click()
  await page.getByRole('menuitem', { name: /Delete note/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete this note?' })
  await expect(dialog).toContainText(`“${doomed}”`)
  await dialog.getByRole('button', { name: 'Delete' }).click()

  await expect(page.getByRole('status').filter({ hasText: /^Deleted / })).toHaveText(
    `Deleted ${doomed}. Now showing ${remaining}.`,
  )
  await expect(note.title).toHaveText(remaining)
  await expect(archivedNote(page).notice).toHaveCount(0)
  expect((await request.get(`/api/notes/${shown.id}`)).status()).toBe(404)
})
