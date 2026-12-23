import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { png } from './png'
import { editor } from './support'

test.beforeEach(async ({ request }) => {
  // A fresh Current note each time: Attachments stay with their Note.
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
  const current = await (await request.get('/api/current')).json()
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
  await noteWithThreeImages(request)
  await page.goto('/')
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
