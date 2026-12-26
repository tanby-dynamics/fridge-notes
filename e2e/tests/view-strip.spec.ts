import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { png } from './png'
import { editor, latestNote } from './support'

test.beforeEach(async ({ request }) => {
  // A new Latest edited note each time, for the fresh Device to open: Attachments stay with their Note.
  expect((await request.post('/api/notes')).ok()).toBe(true)
})

/** A tap on a phone, a click on a desktop. */
async function press(target: Locator) {
  if (test.info().project.name === 'phone') await target.tap()
  else await target.click()
}

/**
 * Makes the Current note hold three Images, with text between them, through
 * the API. The first is a very tall receipt, so the second only shows when
 * the strip has really scrolled to it.
 */
async function noteWithThreeImages(request: APIRequestContext) {
  const current = await latestNote(request)
  const upload = async (name: string, bytes: Buffer) => {
    const res = await request.post(`/api/notes/${current.id}/attachments?kind=image`, {
      multipart: { file: { name, mimeType: 'image/png', buffer: bytes } },
    })
    expect(res.status()).toBe(201)
    return (await res.json()) as { id: number; filename: string }
  }
  const images = [
    await upload('receipt.png', png(400, 3200)),
    await upload('fuse-box.png', png(800, 600)),
    await upload('boiler.png', png(600, 900)),
  ]
  const [a, b, c] = images.map((i) => `[[attachment:${i.id}]]`)
  const body = `Receipt:\n${a}\nFuses:\n${b}\nBoiler:\n${c}\nThe end.`
  expect((await request.put(`/api/notes/${current.id}`, { data: { title: 'Photos', body } })).ok()).toBe(true)
  return images
}

/** The open strip, as someone using it sees it. */
function strip(page: Page) {
  const root = page.getByRole('dialog', { name: 'Images' })
  return {
    root,
    position: root.getByTestId('strip-position'),
    filename: root.getByTestId('strip-filename'),
    original: root.getByRole('link', { name: 'Original' }),
    done: root.getByRole('button', { name: 'Done' }),
    image: (name: string) => root.getByRole('img', { name }),
  }
}

/** Selects the inline Image called `name` and taps View on it. */
async function view(page: Page, name: string) {
  const image = editor(page).root.getByRole('img', { name })
  await image.scrollIntoViewIfNeeded()
  await press(image)
  await press(page.getByRole('button', { name: 'View' }))
}

test('View on the second of three Images opens the strip at “2 of 3”, with that Image in view', async ({ page, request }) => {
  const [receipt] = await noteWithThreeImages(request)
  // The tall Image above arrives late, after the strip has opened, and with no
  // scroll anchoring (as in Safari) to hide it pushing the tapped one down.
  await page.route(new RegExp(`/api/attachments/${receipt.id}(/display)?$`), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await route.continue()
  })
  await page.goto('/')
  await page.addStyleTag({ content: '* { overflow-anchor: none !important }' })
  await view(page, 'fuse-box.png')

  const s = strip(page)
  await expect(s.root).toBeVisible()
  await expect(s.position).toHaveText('2 of 3')
  await expect(s.filename).toHaveText('fuse-box.png')
  // Every Image of the Note, in Note order.
  await expect(s.root.getByRole('img')).toHaveCount(3)
  expect(await s.root.getByRole('img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('alt')))).toEqual([
    'receipt.png',
    'fuse-box.png',
    'boiler.png',
  ])

  // The tapped Image is in view, its top just under the sticky header, and
  // stays there as the Images around it load.
  const target = s.image('fuse-box.png')
  await expect.poll(() => target.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(800)
  const above = s.image('receipt.png')
  await expect.poll(() => above.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(400)
  await expect(target).toBeInViewport()
  const header = (await s.position.locator('..').boundingBox())!
  await expect
    .poll(async () => Math.abs((await target.boundingBox())!.y - (header.y + header.height)))
    .toBeLessThanOrEqual(16)
  await expect(s.position).toHaveText('2 of 3')

  // Full width, no cap, lazy and async, from the display URL.
  const box = (await target.boundingBox())!
  expect(box.width).toBeCloseTo(page.viewportSize()!.width, 0)
  expect(box.height).toBeCloseTo((box.width * 600) / 800, 0)
  for (const img of await s.root.getByRole('img').all()) {
    await expect(img).toHaveAttribute('decoding', 'async')
  }
  await expect(s.image('receipt.png')).toHaveAttribute('loading', 'lazy')
  await expect(s.image('boiler.png')).toHaveAttribute('loading', 'lazy')
})

test('Original opens the original file of the Image shown, at its original URL', async ({ page, request }) => {
  const images = await noteWithThreeImages(request)
  await page.goto('/')
  await view(page, 'fuse-box.png')
  const s = strip(page)
  await expect(s.position).toHaveText('2 of 3')
  await expect(s.original).toHaveAttribute('href', `/api/attachments/${images[1].id}`)

  const popup = page.waitForEvent('popup')
  await press(s.original)
  const opened = await popup
  await expect.poll(() => new URL(opened.url()).pathname).toBe(`/api/attachments/${images[1].id}`)
  await opened.close()
})

test('Done closes the strip, and so does Back, which leaves the app on the Note', async ({ page, request }) => {
  await noteWithThreeImages(request)
  await page.goto('/')
  const url = page.url()
  const s = strip(page)
  const note = editor(page)
  const before = await page.evaluate(() => history.length)

  await view(page, 'fuse-box.png')
  await expect(s.root).toBeVisible()
  // Opening the View pushes one history entry.
  expect(await page.evaluate(() => history.length)).toBe(before + 1)
  await press(s.done)
  await expect(s.root).toHaveCount(0)
  await expect(note.root.getByRole('img', { name: 'fuse-box.png' })).toBeVisible()
  expect(page.url()).toBe(url)

  // Done took its entry back off, so Back now closes a strip opened again.
  await view(page, 'boiler.png')
  await expect(s.position).toHaveText('3 of 3')
  await page.goBack()
  await expect(s.root).toHaveCount(0)
  expect(page.url()).toBe(url)
  await expect(note.title).toHaveText('Photos')
  await expect(note.root.getByRole('img', { name: 'boiler.png' })).toBeVisible()
  // Each open pushed one entry, which its own close used up.
  expect(await page.evaluate(() => history.length)).toBe(before + 1)
})

test('at 375 px the strip has no sideways scroll, and scrolling it moves “n of N” on', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await noteWithThreeImages(request)
  await page.goto('/')
  await view(page, 'receipt.png')
  const s = strip(page)
  await expect(s.position).toHaveText('1 of 3')
  await expect(s.filename).toHaveText('receipt.png')

  const sideways = () =>
    s.root.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    )
  expect(await sideways()).toBe(true)

  // Scroll the strip down to its end, as a person would.
  const box = (await s.root.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 40 && (await s.position.textContent()) !== '3 of 3'; i++) await page.mouse.wheel(0, 1000)
  await expect(s.position).toHaveText('3 of 3')
  await expect(s.filename).toHaveText('boiler.png')
  for (const img of await s.root.getByRole('img').all()) {
    expect((await img.boundingBox())!.width).toBeLessThanOrEqual(375)
  }
  expect(await sideways()).toBe(true)
})
