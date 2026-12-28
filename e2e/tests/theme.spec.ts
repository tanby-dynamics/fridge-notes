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

test('the app menu toggles dark mode, and this browser keeps it after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await expect(html(page)).not.toHaveClass(/\bdark\b/)

  const menu = await openAppMenu(page)
  const toggle = menu.getByRole('menuitemcheckbox', { name: 'Dark mode' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(html(page)).toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => localStorage.getItem('fridge-notes.theme'))).toBe('dark')

  await page.reload()
  await expect(html(page)).toHaveClass(/\bdark\b/)
  await openAppMenu(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  await toggle.click()
  await expect(html(page)).not.toHaveClass(/\bdark\b/)

  // Once chosen, Light stays when the device is dark.
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await openAppMenu(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(html(page)).not.toHaveClass(/\bdark\b/)
})

test('until a theme is chosen the app follows the device, including when it changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(html(page)).toHaveClass(/\bdark\b/)
  const menu = await openAppMenu(page)
  const toggle = menu.getByRole('menuitemcheckbox', { name: 'Dark mode' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html(page)).not.toHaveClass(/\bdark\b/)
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await page.evaluate(() => localStorage.getItem('fridge-notes.theme'))).toBeNull()
})

test('the app menu links to the website, which opens in a new tab and closes the menu', async ({
  page,
  context,
}) => {
  // Answered here, so the test never depends on the real site being up.
  await context.route('https://fridgenotes.tanbydynamics.co/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Fridge Notes website</title>' }),
  )
  await page.goto('/')
  const menu = await openAppMenu(page)
  const link = menu.getByRole('menuitem', { name: 'Fridge Notes website' })
  await expect(link).toHaveAttribute('href', 'https://fridgenotes.tanbydynamics.co')
  await expect(link).toHaveAttribute('target', '_blank')

  const popup = context.waitForEvent('page')
  await link.click()
  const tab = await popup
  await expect(tab).toHaveURL(/^https:\/\/fridgenotes\.tanbydynamics\.co\/?$/)
  await expect(menu).toBeHidden()
})

test('the app menu ends with a Support link to GitHub Issues, which opens in a new tab and closes the menu', async ({
  page,
  context,
}) => {
  // Answered here, so the test never depends on GitHub being up.
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Issues</title>' }),
  )
  await page.goto('/')
  const menu = await openAppMenu(page)
  const link = menu.getByRole('menuitem').last()
  await expect(link).toHaveAccessibleName('Support')
  await expect(link).toHaveAttribute('target', '_blank')

  const popup = context.waitForEvent('page')
  await link.click()
  const tab = await popup
  await expect(tab).toHaveURL('https://github.com/tanby-dynamics/fridge-notes/issues')
  await expect(menu).toBeHidden()
})

test('Escape closes the app menu without changing the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const menu = await openAppMenu(page)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(html(page)).not.toHaveClass(/\bdark\b/)
})
