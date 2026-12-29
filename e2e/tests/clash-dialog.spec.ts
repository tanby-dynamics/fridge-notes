// A merge that finds a Clash (ADR 0005) asks which version to keep: mine,
// theirs, or both (theirs first). Everything that didn't clash is merged
// already. Typing waits while the dialog is open; closing it keeps both.
import { expect, type Page } from '@playwright/test'
import { autosaveOf, editor, latestNote, resetLatestNote, saveNote, test } from './support'

test.beforeEach(async ({ request }) => {
  await resetLatestNote(request)
})

const clashDialog = (page: Page) => page.getByRole('dialog', { name: 'Which version to keep?' })

/** The dialog's part for one Clash: the group showing my version and theirs. */
const clash = (page: Page, n: number) => clashDialog(page).getByRole('group').nth(n)

/**
 * Both Devices open a Note with a shopping list; the other Device changes
 * `line` to `theirs` and saves, then this page changes it to `mine` and its
 * save is refused, merged, and the dialog opens.
 */
async function clashOver(
  page: Page,
  other: Page,
  request: Parameters<typeof latestNote>[0],
  { line, theirs, mine }: { line: string; theirs: string; mine: string },
) {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: 'Shopping', body: `bread\n${line}\njam` })
  await page.goto('/')
  await other.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['bread', line, 'jam'])
  await expect(editor(other).paragraphs).toHaveText(['bread', line, 'jam'])

  await replaceLine(other, line, theirs)
  // An unclashing change of theirs, which is merged whatever is chosen.
  await editor(other).paragraphs.filter({ hasText: 'jam' }).click()
  await other.keyboard.press('End')
  const saved = autosaveOf(other, 'jam!')
  await other.keyboard.type('!')
  await saved

  const refused = page.waitForResponse((res) => res.request().method() === 'PUT' && res.status() === 409)
  await replaceLine(page, line, mine)
  await refused
  await expect(clashDialog(page)).toBeVisible()
}

async function replaceLine(page: Page, line: string, text: string) {
  await editor(page).paragraphs.filter({ hasText: line }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.type(text)
}

test('the dialog shows my version and theirs, and Keep mine keeps mine', async ({ page, anotherDevice, request }) => {
  const other = await anotherDevice()
  await clashOver(page, other, request, { line: 'milk', theirs: 'soy milk', mine: 'oat milk' })

  await expect(clash(page, 0).getByText('oat milk')).toBeVisible()
  await expect(clash(page, 0).getByText('soy milk')).toBeVisible()
  const saved = autosaveOf(page, 'oat milk')
  await clash(page, 0).getByRole('button', { name: 'Keep mine' }).click()
  await saved

  await expect(clashDialog(page)).toBeHidden()
  await expect(editor(page).paragraphs).toHaveText(['bread', 'oat milk', 'jam!'])
  expect((await latestNote(request)).body).toBe('bread\noat milk\njam!')
})

test('Keep theirs keeps theirs', async ({ page, anotherDevice, request }) => {
  const other = await anotherDevice()
  await clashOver(page, other, request, { line: 'milk', theirs: 'soy milk', mine: 'oat milk' })

  await clash(page, 0).getByRole('button', { name: 'Keep theirs' }).click()

  await expect(clashDialog(page)).toBeHidden()
  await expect(editor(page).paragraphs).toHaveText(['bread', 'soy milk', 'jam!'])
  expect((await latestNote(request)).body).toBe('bread\nsoy milk\njam!')
})

test('Keep both puts their line first and mine second', async ({ page, anotherDevice, request }) => {
  const other = await anotherDevice()
  await clashOver(page, other, request, { line: 'milk', theirs: 'soy milk', mine: 'oat milk' })

  const saved = autosaveOf(page, 'oat milk')
  await clash(page, 0).getByRole('button', { name: 'Keep both' }).click()
  await saved

  await expect(editor(page).paragraphs).toHaveText(['bread', 'soy milk', 'oat milk', 'jam!'])
  expect((await latestNote(request)).body).toBe('bread\nsoy milk\noat milk\njam!')
  await other.reload()
  await expect(editor(other).paragraphs).toHaveText(['bread', 'soy milk', 'oat milk', 'jam!'])
})

test('closing the dialog without choosing keeps both', async ({ page, anotherDevice, request }) => {
  const other = await anotherDevice()
  await clashOver(page, other, request, { line: 'milk', theirs: 'soy milk', mine: 'oat milk' })

  const saved = autosaveOf(page, 'oat milk')
  await page.keyboard.press('Escape')
  await saved

  await expect(clashDialog(page)).toBeHidden()
  expect((await latestNote(request)).body).toBe('bread\nsoy milk\noat milk\njam!')
})

test('typing waits while the dialog is open', async ({ page, anotherDevice, request }) => {
  const other = await anotherDevice()
  await clashOver(page, other, request, { line: 'milk', theirs: 'soy milk', mine: 'oat milk' })

  await expect(editor(page).root).not.toBeEditable()
  await page.keyboard.type('xyz')
  await clash(page, 0).getByRole('button', { name: 'Keep mine' }).click()

  await expect(editor(page).root).toBeEditable()
  await expect(editor(page).paragraphs).toHaveText(['bread', 'oat milk', 'jam!'])
  await expect.poll(async () => (await latestNote(request)).body).toBe('bread\noat milk\njam!')
})

test('a save elsewhere while choosing is merged too, and may ask again', async ({ page, anotherDevice, request }) => {
  const other = await anotherDevice()
  await clashOver(page, other, request, { line: 'milk', theirs: 'soy milk', mine: 'oat milk' })
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: 'Shopping', body: 'bread\nalmond milk\njam!' })

  const refusedAgain = page.waitForResponse((res) => res.request().method() === 'PUT' && res.status() === 409)
  await clash(page, 0).getByRole('button', { name: 'Keep mine' }).click()
  await refusedAgain
  await expect(clash(page, 0).getByText('almond milk')).toBeVisible()
  await expect(clash(page, 0).getByText('oat milk')).toBeVisible()
  const saved = autosaveOf(page, 'oat milk')
  await clash(page, 0).getByRole('button', { name: 'Keep mine' }).click()
  await saved

  await expect(clashDialog(page)).toBeHidden()
  expect((await latestNote(request)).body).toBe('bread\noat milk\njam!')
})

test('each Clash is settled its own way, and the result is saved after the last choice', async ({
  page,
  anotherDevice,
  request,
}) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: 'Shopping', body: 'milk\nbread\njam' })
  await page.goto('/')
  const other = await anotherDevice()
  await other.goto('/')
  await expect(editor(page).paragraphs).toHaveText(['milk', 'bread', 'jam'])
  await expect(editor(other).paragraphs).toHaveText(['milk', 'bread', 'jam'])

  await replaceLine(other, 'milk', 'soy milk')
  await replaceLine(other, 'jam', 'honey')
  const theirs = autosaveOf(other, 'honey')
  await theirs

  const refused = page.waitForResponse((res) => res.request().method() === 'PUT' && res.status() === 409)
  await replaceLine(page, 'milk', 'oat milk')
  await replaceLine(page, 'jam', 'marmalade')
  await refused
  await expect(clashDialog(page).getByRole('group')).toHaveCount(2)

  await clash(page, 0).getByRole('button', { name: 'Keep mine' }).click()
  // Not saved until every Clash has its choice.
  await expect(clashDialog(page)).toBeVisible()
  const saved = autosaveOf(page, 'oat milk')
  await clash(page, 1).getByRole('button', { name: 'Keep theirs' }).click()
  await saved

  await expect(clashDialog(page)).toBeHidden()
  await expect(editor(page).paragraphs).toHaveText(['oat milk', 'bread', 'honey'])
  expect((await latestNote(request)).body).toBe('oat milk\nbread\nhoney')
})

test('Keep both for a Title Clash keeps their Title and puts mine first in the body', async ({
  page,
  anotherDevice,
  request,
}) => {
  const { id } = await latestNote(request)
  await saveNote(request, id, { title: 'Shopping', body: 'milk' })
  await page.goto('/')
  const other = await anotherDevice()
  await other.goto('/')
  await expect(editor(page).title).toHaveText('Shopping')
  await expect(editor(other).title).toHaveText('Shopping')

  await editor(other).title.click()
  await other.keyboard.press('End')
  const theirs = autosaveOf(other, 'Groceries')
  await other.keyboard.press('Shift+Home')
  await other.keyboard.type('Groceries')
  await theirs

  const refused = page.waitForResponse((res) => res.request().method() === 'PUT' && res.status() === 409)
  await editor(page).title.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.type('Weekly shop')
  await refused

  await expect(clash(page, 0).getByText('Weekly shop')).toBeVisible()
  await expect(clash(page, 0).getByText('Groceries')).toBeVisible()
  const saved = autosaveOf(page, 'Weekly shop')
  await clash(page, 0).getByRole('button', { name: 'Keep both' }).click()
  await saved

  await expect(editor(page).title).toHaveText('Groceries')
  await expect(editor(page).paragraphs).toHaveText(['Weekly shop', 'milk'])
  const stored = await latestNote(request)
  expect(stored.title).toBe('Groceries')
  expect(stored.body).toBe('Weekly shop\nmilk')
})
