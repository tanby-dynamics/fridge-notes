import { expect, test, type Page } from '@playwright/test'
import { shell } from './support'

/** Opens the app menu, opening the drawer first on phones. */
async function openAppMenu(page: Page) {
  const app = shell(page)
  if (await app.menuButton.isVisible()) await app.menuButton.click()
  await app.appMenuButton.click()
  return page.getByRole('menu', { name: 'App' })
}

const html = (page: Page) => page.locator('html')

test('the app menu switches to Dark, and this browser keeps it after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await expect(html(page)).not.toHaveClass(/\bdark\b/)

  const menu = await openAppMenu(page)
  await expect(menu.getByRole('menuitemradio', { name: 'System' })).toHaveAttribute('aria-checked', 'true')
  await menu.getByRole('menuitemradio', { name: 'Dark' }).click()
  await expect(menu).toBeHidden()
  await expect(html(page)).toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => localStorage.getItem('fridge-notes.theme'))).toBe('dark')

  await page.reload()
  await expect(html(page)).toHaveClass(/\bdark\b/)
  const again = await openAppMenu(page)
  await expect(again.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')

  await again.getByRole('menuitemradio', { name: 'Light' }).click()
  await expect(html(page)).not.toHaveClass(/\bdark\b/)
})

test('System follows the device, including when it changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(html(page)).toHaveClass(/\bdark\b/)

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html(page)).not.toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => localStorage.getItem('fridge-notes.theme'))).toBeNull()
})

test('Escape closes the app menu without changing the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const menu = await openAppMenu(page)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(html(page)).not.toHaveClass(/\bdark\b/)
})
