// Image display variants (#28): at upload, the server makes one display-sized
// WebP of each Image and serves it from /display, keeping the original byte for
// byte. Fixtures are made here with real sharp rather than committed.
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const MiB = 1024 * 1024

function multipart(filename: string, type: string, bytes: Buffer) {
  const boundary = '----fridge-notes-variant-boundary'
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: ${type}\r\n\r\n`
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  }
}

async function latestNoteId(app: App): Promise<number> {
  return (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().id
}

async function uploadImage(app: App, filename: string, type: string, bytes: Buffer) {
  const noteId = await latestNoteId(app)
  const res = await app.inject({
    method: 'POST',
    url: `/api/notes/${noteId}/attachments?kind=image`,
    ...multipart(filename, type, bytes),
  })
  expect(res.statusCode).toBe(201)
  return { noteId, attachment: res.json() }
}

const get = (app: App, url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers })

/** A solid-colour image, left half red and right half blue, so which way up it is shows in its pixels. */
async function twoTone(width: number, height: number) {
  const half = await sharp({ create: { width: width / 2, height, channels: 3, background: '#0000ff' } }).png().toBuffer()
  return sharp({ create: { width, height, channels: 3, background: '#ff0000' } }).composite([
    { input: half, left: width / 2, top: 0 },
  ])
}

/** The colour of one pixel, as 'red', 'blue' or the raw values. */
async function colourAt(image: Buffer, x: number, y: number) {
  const { data } = await sharp(image).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true })
  const [r, , b] = data
  if (r! > 200 && b! < 60) return 'red'
  if (b! > 200 && r! < 60) return 'blue'
  return [...data].join(',')
}

describe('a large Image', () => {
  it('gets a WebP display variant at most 1600 px wide, and the original is served byte for byte', async () => {
    const { app } = await startApp()
    const jpeg = await (await twoTone(4000, 3000)).jpeg({ quality: 95 }).toBuffer()

    const { attachment } = await uploadImage(app, 'fridge.jpg', 'image/jpeg', jpeg)

    expect(attachment).toMatchObject({ width: 4000, height: 3000, hasVariant: true })
    const display = await get(app, `/api/attachments/${attachment.id}/display`)
    expect(display.statusCode).toBe(200)
    expect(display.headers['content-type']).toBe('image/webp')
    expect(display.headers['content-length']).toBe(String(display.rawPayload.length))
    const meta = await sharp(display.rawPayload).metadata()
    expect(meta).toMatchObject({ format: 'webp', width: 1600, height: 1200 })

    const original = await get(app, `/api/attachments/${attachment.id}`)
    expect(original.headers['content-type']).toBe('image/jpeg')
    expect(original.rawPayload.equals(jpeg)).toBe(true)
  })

  it('is turned upright per its EXIF orientation, and its variant carries no GPS or other metadata', async () => {
    const { app } = await startApp()
    // Stored landscape, red on the left; orientation 6 means "rotate 90° clockwise to show",
    // so upright it's portrait with red on top.
    const jpeg = await (await twoTone(3200, 2000))
      .jpeg({ quality: 95 })
      .withExif({
        IFD0: { Make: 'FridgeCam', Software: 'test' },
        IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '33/1 51/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '151/1 12/1 0/1' },
      })
      .withMetadata({ orientation: 6 })
      .toBuffer()
    const source = await sharp(jpeg).metadata()
    expect(source.orientation).toBe(6)
    expect(source.exif?.includes('FridgeCam')).toBe(true)

    const { attachment } = await uploadImage(app, 'rotated.jpg', 'image/jpeg', jpeg)

    expect(attachment).toMatchObject({ width: 2000, height: 3200, hasVariant: true })
    const display = (await get(app, `/api/attachments/${attachment.id}/display`)).rawPayload
    const meta = await sharp(display).metadata()
    expect(meta).toMatchObject({ format: 'webp', width: 1600, height: 2560 })
    expect(meta.orientation).toBeUndefined()
    expect(meta.exif).toBeUndefined()
    expect(meta.icc).toBeUndefined()
    expect(meta.xmp).toBeUndefined()
    expect(await colourAt(display, 800, 10)).toBe('red')
    expect(await colourAt(display, 800, 2550)).toBe('blue')

    const original = (await get(app, `/api/attachments/${attachment.id}`)).rawPayload
    expect(original.equals(jpeg)).toBe(true)
  })
})

describe('an Image with no variant', () => {
  async function servedAsOriginal(app: App, id: number, original: Buffer, type: string) {
    const display = await get(app, `/api/attachments/${id}/display`)
    expect(display.statusCode).toBe(200)
    expect(display.headers['content-type']).toBe(type)
    expect(display.rawPayload.equals(original)).toBe(true)
  }

  it('is a small one: no wider than 1600 px and no bigger than 1 MiB', async () => {
    const { app } = await startApp()
    const png = await (await twoTone(1600, 900)).png().toBuffer()
    expect(png.length).toBeLessThan(MiB)

    const { attachment } = await uploadImage(app, 'small.png', 'image/png', png)

    expect(attachment).toMatchObject({ width: 1600, height: 900, hasVariant: false })
    await servedAsOriginal(app, attachment.id, png, 'image/png')
  })

  it('is a very tall one, whose variant would be over 16383 px tall', async () => {
    const { app } = await startApp()
    // 1700 wide, so it would be scaled to 1600 wide and 16941 tall.
    const jpeg = await (await twoTone(1700, 18000)).jpeg().toBuffer()

    const { attachment } = await uploadImage(app, 'receipt.jpg', 'image/jpeg', jpeg)

    expect(attachment).toMatchObject({ width: 1700, height: 18000, hasVariant: false })
    await servedAsOriginal(app, attachment.id, jpeg, 'image/jpeg')
  })

  it('is an animated GIF, even a wide one', async () => {
    const { app } = await startApp()
    const frame = (colour: string) =>
      sharp({ create: { width: 1800, height: 200, channels: 3, background: colour } }).png().toBuffer()
    const gif = await sharp([await frame('#ff0000'), await frame('#0000ff')], { join: { animated: true } })
      .gif()
      .toBuffer()
    expect((await sharp(gif).metadata()).pages).toBe(2)

    const { attachment } = await uploadImage(app, 'wave.gif', 'image/gif', gif)

    expect(attachment).toMatchObject({ width: 1800, height: 200, hasVariant: false })
    await servedAsOriginal(app, attachment.id, gif, 'image/gif')
  })

  it('is an animated WebP, even a wide one', async () => {
    const { app } = await startApp()
    const frame = (colour: string) =>
      sharp({ create: { width: 1800, height: 200, channels: 3, background: colour } }).png().toBuffer()
    const webp = await sharp([await frame('#ff0000'), await frame('#0000ff')], { join: { animated: true } })
      .webp()
      .toBuffer()
    expect((await sharp(webp).metadata()).pages).toBe(2)

    const { attachment } = await uploadImage(app, 'wave.webp', 'image/webp', webp)

    expect(attachment).toMatchObject({ width: 1800, height: 200, hasVariant: false })
    await servedAsOriginal(app, attachment.id, webp, 'image/webp')
  })

  it('is one the server can’t decode: it still completes as an Image, with no dimensions, served as the original', async () => {
    const { app } = await startApp()
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3 * MiB, 0x5a)])

    const { noteId, attachment } = await uploadImage(app, 'IMG_0001.heic', 'image/heic', corrupt)

    expect(attachment).toMatchObject({ kind: 'image', width: null, height: null, hasVariant: false })
    const note = (await get(app, `/api/notes/${noteId}`)).json()
    expect(note.attachments).toEqual([attachment])
    const display = await get(app, `/api/attachments/${attachment.id}/display`)
    expect(display.rawPayload.equals(corrupt)).toBe(true)
    expect(display.headers['content-disposition']).toMatch(/^attachment;/)
  })
})

describe('the display URL', () => {
  it('supports Range requests on a variant, with the same headers as the original', async () => {
    const { app } = await startApp()
    const jpeg = await (await twoTone(4000, 3000)).jpeg().toBuffer()
    const { attachment } = await uploadImage(app, 'fridge door.jpg', 'image/jpeg', jpeg)
    const whole = (await get(app, `/api/attachments/${attachment.id}/display`)).rawPayload

    const part = await get(app, `/api/attachments/${attachment.id}/display`, { range: 'bytes=10-99' })

    expect(part.statusCode).toBe(206)
    expect(part.headers['content-range']).toBe(`bytes 10-99/${whole.length}`)
    expect(part.headers['accept-ranges']).toBe('bytes')
    expect(part.headers['x-content-type-options']).toBe('nosniff')
    expect(part.headers['content-disposition']).toBe(`inline; filename="fridge door.webp"; filename*=UTF-8''fridge%20door.webp`)
    expect(part.rawPayload.equals(whole.subarray(10, 100))).toBe(true)
    const past = await get(app, `/api/attachments/${attachment.id}/display`, { range: `bytes=${whole.length}-` })
    expect(past.statusCode).toBe(416)
  })

  it('is 404 for an Attachment that does not exist', async () => {
    const { app } = await startApp()
    expect((await get(app, '/api/attachments/999/display')).statusCode).toBe(404)
  })
})

describe('recorded dimensions', () => {
  it('come back with the Note’s Attachments, and Files have none', async () => {
    const { app } = await startApp()
    const jpeg = await (await twoTone(2400, 1800)).jpeg().toBuffer()
    const { noteId, attachment } = await uploadImage(app, 'a.jpg', 'image/jpeg', jpeg)
    const file = (
      await app.inject({
        method: 'POST',
        url: `/api/notes/${noteId}/attachments?kind=file`,
        ...multipart('photo-as-file.jpg', 'image/jpeg', jpeg),
      })
    ).json()

    const note = (await get(app, `/api/notes/${noteId}`)).json()

    expect(note.attachments).toEqual([
      expect.objectContaining({ id: attachment.id, width: 2400, height: 1800, hasVariant: true }),
      expect.objectContaining({ id: file.id, width: null, height: null, hasVariant: false }),
    ])
  })
})

describe('deleting the Note', () => {
  it('removes its Images’ variants and their chunks too', async () => {
    // Storage itself is the criterion, which no API response can show, so the
    // chunk rows are counted through a second, read-only connection.
    const { app, dataDir } = await startApp()
    // Noise doesn't compress, so this variant spans more than one 1 MiB chunk.
    const noise = await sharp(randomBytes(1600 * 1400 * 3), { raw: { width: 1600, height: 1400, channels: 3 } })
      .jpeg({ quality: 100 })
      .toBuffer()
    const { noteId, attachment } = await uploadImage(app, 'noise.jpg', 'image/jpeg', noise)
    expect(attachment.hasVariant).toBe(true)
    const variant = await get(app, `/api/attachments/${attachment.id}/display`)
    expect(variant.rawPayload.length).toBeGreaterThan(MiB)
    expect(stored(dataDir, 'display_variant_chunks')).toBe(2)

    expect((await app.inject({ method: 'DELETE', url: `/api/notes/${noteId}` })).statusCode).toBe(200)

    expect(stored(dataDir, 'display_variants')).toBe(0)
    expect(stored(dataDir, 'display_variant_chunks')).toBe(0)
    expect((await get(app, `/api/attachments/${attachment.id}/display`)).statusCode).toBe(404)
  })
})

/** How many rows a table holds, read through a second connection. */
function stored(dataDir: string, table: string): number {
  const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
  try {
    return db.prepare(`SELECT count(*) FROM ${table}`).pluck().get() as number
  } finally {
    db.close()
  }
}
