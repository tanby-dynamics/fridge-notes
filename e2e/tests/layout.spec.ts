import { expect, test } from '@playwright/test'
import { editor, resetCurrentNote } from './support'

test('at 375 px wide nothing scrolls sideways, even with a long unbroken line', async ({ page, request }) => {
  const current = await resetCurrentNote(request)
  await request.put(`/api/notes/${current.id}`, {
    data: {
      title: 'A very long title that keeps going well past the width of any phone screen at all',
      body: `https://example.org/${'a-really-long-path-segment-'.repeat(20)}\n${'x'.repeat(400)}`,
    },
  })
  await page.setViewportSize({ width: 375, height: 740 })

  await page.goto('/')
  await expect(editor(page).paragraphs).toHaveCount(2)

  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(widths.client).toBe(375)
  expect(widths.scroll).toBeLessThanOrEqual(widths.client)
})
