// Attachments through the HTTP API: uploading a File, reading it back, and how
// it's served.
import Database from 'better-sqlite3'
import Fastify from 'fastify'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { migrations } from '../src/db/migrations/index.js'
import { openUpgradedDatabase } from '../src/db/upgrade.js'
import { multipart, startApp, tempDataDir } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const MiB = 1024 * 1024

/** Bytes that differ at every offset, so a misplaced chunk can't go unnoticed. */
function patterned(size: number): Buffer {
  const bytes = Buffer.alloc(size)
  for (let i = 0; i < size; i++) bytes[i] = (i * 31 + (i >> 11)) & 0xff
  return bytes
}

async function latestNoteId(app: App): Promise<number> {
  return (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().id
}

function upload(app: App, noteId: number, file: { filename: string; type?: string; bytes: Buffer }) {
  return app.inject({ method: 'POST', url: `/api/notes/${noteId}/attachments?kind=file`, ...multipart(file) })
}

describe('uploading a File', () => {
  it('returns the complete Attachment, and its bytes read back exactly', async () => {
    const { app } = await startApp()
    const noteId = await latestNoteId(app)
    const bytes = patterned(2 * MiB + 12345)

    const res = await upload(app, noteId, { filename: 'boiler-manual.pdf', type: 'application/pdf', bytes })

    expect(res.statusCode).toBe(201)
    const attachment = res.json()
    expect(attachment).toMatchObject({
      id: expect.any(Number),
      kind: 'file',
      filename: 'boiler-manual.pdf',
      mimeType: 'application/pdf',
      size: bytes.length,
    })

    const read = await app.inject({ method: 'GET', url: `/api/attachments/${attachment.id}` })
    expect(read.statusCode).toBe(200)
    expect(read.headers['content-type']).toBe('application/pdf')
    expect(read.headers['content-length']).toBe(String(bytes.length))
    expect(read.rawPayload.equals(bytes)).toBe(true)
  })
})

describe('uploading an Image', () => {
  it('returns a complete Attachment of kind image, listed with the Note and served as the original', async () => {
    const { app } = await startApp()
    const noteId = await latestNoteId(app)
    const bytes = patterned(5000)

    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/attachments?kind=image`,
      ...multipart({ filename: 'boiler.jpg', type: 'image/jpeg', bytes }),
    })

    expect(res.statusCode).toBe(201)
    const image = res.json()
    expect(image).toMatchObject({ kind: 'image', filename: 'boiler.jpg', mimeType: 'image/jpeg', size: bytes.length })
    expect((await app.inject({ method: 'GET', url: `/api/notes/${noteId}` })).json().attachments).toEqual([image])
    const read = await app.inject({ method: 'GET', url: `/api/attachments/${image.id}` })
    expect(read.headers['content-disposition']).toMatch(/^inline;/)
    expect(read.rawPayload.equals(bytes)).toBe(true)
  })

  it('refuses a kind that is neither image nor file', async () => {
    const { app } = await startApp()
    const noteId = await latestNoteId(app)

    const res = await app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/attachments?kind=video`,
      ...multipart({ filename: 'a.mp4', bytes: patterned(10) }),
    })

    expect(res.statusCode).toBe(400)
  })
})

describe('a Note’s Attachments', () => {
  it('are returned with the Note once complete, without changing its revision', async () => {
    const { app } = await startApp()
    const before = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()

    const attachment = (await upload(app, before.id, { filename: 'a.txt', type: 'text/plain', bytes: patterned(10) })).json()

    const note = (await app.inject({ method: 'GET', url: `/api/notes/${before.id}` })).json()
    expect(note.attachments).toEqual([attachment])
    expect(note.revision).toBe(before.revision)
    expect((await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().attachments).toEqual([attachment])
  })

  it('leave out an upload that is still in progress', async () => {
    const { app } = await startApp()
    const noteId = await latestNoteId(app)
    const { headers, payload } = multipart({ filename: 'big.bin', bytes: patterned(3 * MiB) })
    const body = new PassThrough()

    const uploading = app.inject({ method: 'POST', url: `/api/notes/${noteId}/attachments?kind=file`, headers, payload: body })
    // Send all but the last few bytes, and let the server take in what it has.
    body.write(payload.subarray(0, payload.length - 100))
    await settled(body)

    const during = (await app.inject({ method: 'GET', url: `/api/notes/${noteId}` })).json()
    expect(during.attachments).toEqual([])

    body.end(payload.subarray(payload.length - 100))
    const done = await uploading
    expect(done.statusCode).toBe(201)
    const after = (await app.inject({ method: 'GET', url: `/api/notes/${noteId}` })).json()
    expect(after.attachments.map((a: { id: number }) => a.id)).toEqual([done.json().id])
  })

  it('cannot be uploaded to a Note that does not exist', async () => {
    const { app } = await startApp()

    const res = await upload(app, 999, { filename: 'a.txt', bytes: patterned(10) })

    expect(res.statusCode).toBe(404)
  })
})

describe('how a download is served', () => {
  async function served(filename: string, type: string) {
    const { app } = await startApp()
    const bytes = Buffer.from(type === 'image/png' ? '\x89PNG\r\n\x1a\n' : '<script>alert(1)</script>')
    const { id } = (await upload(app, await latestNoteId(app), { filename, type, bytes })).json()
    return (await app.inject({ method: 'GET', url: `/api/attachments/${id}` })).headers
  }

  it.each([
    ['HTML', 'page.html', 'text/html'],
    ['HTML in capitals', 'page.htm', 'TEXT/HTML'],
    ['SVG', 'drawing.svg', 'image/svg+xml'],
    ['XML', 'feed.xml', 'application/xml'],
    ['a zip', 'backup.zip', 'application/zip'],
    ['an unknown type', 'thing.bin', 'application/octet-stream'],
    ['a HEIC Image', 'IMG_0001.heic', 'image/heic'],
    ['CSV', 'list.csv', 'text/csv'],
  ])('serves %s as a download, with nosniff, so it can never run on the app’s origin', async (_, filename, type) => {
    const headers = await served(filename, type)

    expect(headers['content-disposition']).toMatch(new RegExp(`^attachment; filename="${filename}"`))
    expect(headers['x-content-type-options']).toBe('nosniff')
  })

  it.each(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])('serves %s inline', async (type) => {
    const headers = await served('photo', type)

    expect(headers['content-disposition']).toMatch(/^inline; filename="photo"/)
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['content-type']).toBe(type)
  })

  // Open shows these in a browser tab (stories 55 and 60): nothing in them runs script.
  it.each([
    ['a PDF', 'manual.pdf', 'application/pdf'],
    ['plain text', 'notes.txt', 'text/plain'],
    ['a video', 'clip.mp4', 'video/mp4'],
    ['another video', 'clip.webm', 'video/webm'],
    ['audio', 'song.mp3', 'audio/mpeg'],
  ])('serves %s inline, with nosniff, so Open shows it in a tab', async (_, filename, type) => {
    const headers = await served(filename, type)

    expect(headers['content-disposition']).toMatch(new RegExp(`^inline; filename="${filename}"`))
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['content-type']).toBe(type)
  })

  it('answers a Range request for a video inline, so it can be seeked', async () => {
    const { app } = await startApp()
    const bytes = patterned(3 * MiB)
    const { id } = (await upload(app, await latestNoteId(app), { filename: 'clip.mp4', type: 'video/mp4', bytes })).json()

    const res = await app.inject({ method: 'GET', url: `/api/attachments/${id}`, headers: { range: `bytes=${2 * MiB}-${2 * MiB + 9}` } })

    expect(res.statusCode).toBe(206)
    expect(res.headers['content-range']).toBe(`bytes ${2 * MiB}-${2 * MiB + 9}/${3 * MiB}`)
    expect(res.headers['accept-ranges']).toBe('bytes')
    expect(res.headers['content-disposition']).toMatch(/^inline; /)
    expect(res.rawPayload.equals(bytes.subarray(2 * MiB, 2 * MiB + 10))).toBe(true)
  })

  it('names a download after a filename with characters a header can’t carry as-is', async () => {
    const headers = await served('Füße & co.zip', 'application/zip')

    expect(headers['content-disposition']).toBe(
      `attachment; filename="F__e & co.zip"; filename*=UTF-8''${encodeURIComponent('Füße & co.zip')}`,
    )
  })

  it('is 404 for an Attachment that does not exist', async () => {
    const { app } = await startApp()

    expect((await app.inject({ method: 'GET', url: '/api/attachments/999' })).statusCode).toBe(404)
  })
})

describe('an upload over MAX_UPLOAD_MB', () => {
  it('is refused with 413, and none of it is kept', async () => {
    const { app, dataDir } = await startApp({ env: { MAX_UPLOAD_MB: '1' } })
    const noteId = await latestNoteId(app)

    const res = await upload(app, noteId, { filename: 'too-big.iso', bytes: patterned(MiB + 1) })

    expect(res.statusCode).toBe(413)
    expect(res.json().message).toBe('This file is over the upload cap of 1 MB')
    expect((await app.inject({ method: 'GET', url: `/api/notes/${noteId}` })).json().attachments).toEqual([])
    expect(storedChunks(dataDir)).toBe(0)
  })

  it('is accepted when it is exactly the cap', async () => {
    const { app } = await startApp({ env: { MAX_UPLOAD_MB: '1' } })

    const res = await upload(app, await latestNoteId(app), { filename: 'just-fits.bin', bytes: patterned(MiB) })

    expect(res.statusCode).toBe(201)
    expect(res.json().size).toBe(MiB)
  })
})

describe('a full disk', () => {
  /**
   * Fault injection: real SQLite with a ceiling on the file's size, so writes
   * past about `room` bytes fail with SQLITE_FULL, as on a full disk.
   */
  const fullAfter = (room: number) => ({
    configureDatabase(db: Database.Database) {
      const pageSize = db.pragma('page_size', { simple: true }) as number
      const pages = db.pragma('page_count', { simple: true }) as number
      db.pragma(`max_page_count = ${pages + Math.ceil(room / pageSize)}`)
    },
  })

  it('refuses an upload with 507, frees its chunks at once and logs a warning', async () => {
    const { app, dataDir, logs } = await startApp({ env: { LOG_LEVEL: 'info' }, ...fullAfter(3 * MiB) })
    const noteId = await latestNoteId(app)

    const res = await upload(app, noteId, { filename: 'huge.mkv', bytes: patterned(5 * MiB) })

    expect(res.statusCode).toBe(507)
    expect(res.json().error).toBe('Not enough space on the server')
    expect(storedChunks(dataDir)).toBe(0)
    expect((await app.inject({ method: 'GET', url: `/api/notes/${noteId}` })).json().attachments).toEqual([])
    expect(logs.some((l) => l.level === 40 && /chunks were deleted/.test(l.msg))).toBe(true)

    // The space it took is free again: an upload that fits now succeeds.
    const fits = await upload(app, noteId, { filename: 'small.bin', bytes: patterned(2 * MiB) })
    expect(fits.statusCode).toBe(201)
  })

  it('refuses any other write with 507', async () => {
    const { app } = await startApp(fullAfter(64 * 1024))
    const noteId = await latestNoteId(app)

    const res = await app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}`,
      payload: { title: null, body: 'x'.repeat(512 * 1024) },
      headers: { 'content-type': 'application/json' },
    })

    expect(res.statusCode).toBe(507)
  })
})

/**
 * How many chunk rows the database holds, read through a second connection.
 * The acceptance criteria are about storage itself: a refused or failed upload
 * must leave nothing behind, which no API response can show.
 */
function storedChunks(dataDir: string): number {
  const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
  try {
    return db.prepare('SELECT count(*) FROM attachment_chunks').pluck().get() as number
  } finally {
    db.close()
  }
}

describe('upgrading a database from before Attachments', () => {
  it('keeps its Notes and takes uploads afterwards', async () => {
    // A database as the build before Attachments left it, holding one Note.
    const dataDir = tempDataDir()
    const { db } = openUpgradedDatabase(dataDir, migrations.slice(0, 1), Fastify().log)
    const noteId = db
      .prepare(
        `INSERT INTO notes (title, body, created_at, updated_at)
         VALUES ('Kept', 'old text', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z') RETURNING id`,
      )
      .pluck()
      .get() as number
    db.close()

    const { app } = await startApp({ dataDir })

    expect((await app.inject({ method: 'GET', url: `/api/notes/${noteId}` })).json()).toMatchObject({
      title: 'Kept',
      body: 'old text',
      attachments: [],
    })
    expect((await upload(app, noteId, { filename: 'new.txt', bytes: patterned(3) })).statusCode).toBe(201)
  })
})

describe('Attachment tokens in the notes list', () => {
  it('leaves the Note’s own tokens out of its preview, and shows another Note’s as the literal text it is', async () => {
    const { app } = await startApp()
    const other = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
    const foreign = (await upload(app, other.id, { filename: 'theirs.txt', bytes: patterned(5) })).json()
    const mine = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
    const own = (await upload(app, mine.id, { filename: 'manual.pdf', bytes: patterned(5) })).json()

    await app.inject({
      method: 'PUT',
      url: `/api/notes/${mine.id}`,
      payload: { title: 'Boiler', body: `see [[attachment:${own.id}]] page 4\nnot mine: [[attachment:${foreign.id}]]` },
    })

    const row = (await app.inject({ method: 'GET', url: '/api/notes' })).json().find((n: { id: number }) => n.id === mine.id)
    expect(row.preview).toBe(`see page 4 not mine: [[attachment:${foreign.id}]]`)
  })
})

/** Waits until the server has read everything written to `stream` so far. */
async function settled(stream: PassThrough) {
  for (let i = 0; i < 50 || stream.readableLength > 0; i++) await new Promise((r) => setImmediate(r))
}

describe('Range requests', () => {
  async function uploaded(size: number) {
    const { app } = await startApp()
    const bytes = patterned(size)
    const { id } = (await upload(app, await latestNoteId(app), { filename: 'video.mp4', type: 'video/mp4', bytes })).json()
    const get = (range: string) =>
      app.inject({ method: 'GET', url: `/api/attachments/${id}`, headers: { range } })
    return { bytes, get }
  }

  it('returns 206 with exactly the bytes asked for, across a 1 MiB chunk boundary', async () => {
    const { bytes, get } = await uploaded(3 * MiB)
    const start = MiB - 10
    const end = 2 * MiB + 9 // spans three chunks

    const res = await get(`bytes=${start}-${end}`)

    expect(res.statusCode).toBe(206)
    expect(res.headers['content-range']).toBe(`bytes ${start}-${end}/${bytes.length}`)
    expect(res.headers['content-length']).toBe(String(end - start + 1))
    expect(res.headers['accept-ranges']).toBe('bytes')
    expect(res.rawPayload.equals(bytes.subarray(start, end + 1))).toBe(true)
  })

  it.each([
    ['an open-ended range', 'bytes=2097150-', 2 * MiB - 2, 2 * MiB + 99],
    ['a suffix', 'bytes=-5', 2 * MiB + 95, 2 * MiB + 99],
    ['an end past the last byte', 'bytes=0-99999999', 0, 2 * MiB + 99],
  ])('returns 206 for %s', async (_, range, start, end) => {
    const { bytes, get } = await uploaded(2 * MiB + 100)

    const res = await get(range)

    expect(res.statusCode).toBe(206)
    expect(res.headers['content-range']).toBe(`bytes ${start}-${end}/${bytes.length}`)
    expect(res.rawPayload.equals(bytes.subarray(start, end + 1))).toBe(true)
  })

  it('returns 416 for a range that starts past the end', async () => {
    const { bytes, get } = await uploaded(MiB + 1)

    const res = await get(`bytes=${bytes.length}-`)

    expect(res.statusCode).toBe(416)
    expect(res.headers['content-range']).toBe(`bytes */${bytes.length}`)
  })

  it('returns the whole file for several ranges at once', async () => {
    const { bytes, get } = await uploaded(1000)

    const res = await get('bytes=0-1,5-9')

    expect(res.statusCode).toBe(200)
    expect(res.rawPayload.equals(bytes)).toBe(true)
  })
})
