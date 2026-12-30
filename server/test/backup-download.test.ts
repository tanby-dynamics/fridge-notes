// Downloading a Backup (#54): GET /api/backup streams a zip of notes.json plus
// each Attachment's bytes as its own entry (ADR 0004).
import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { get, request } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import yauzl from 'yauzl'
import type { Db } from '../src/db/database.js'
import { archiveNote, createNote, multipart, pinNote, saveNote, startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const MiB = 1024 * 1024

/** Uploads one Attachment to a Note and returns it. */
async function attach(app: App, noteId: number, kind: 'image' | 'file', file: { filename: string; type: string; bytes: Buffer }) {
  const res = await app.inject({ method: 'POST', url: `/api/notes/${noteId}/attachments?kind=${kind}`, ...multipart(file) })
  expect(res.statusCode).toBe(201)
  return res.json()
}

/** A zip's entries by name, with their bytes and compression method. */
async function unzip(zip: Buffer): Promise<Map<string, { bytes: Buffer; stored: boolean }>> {
  const file = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.fromBuffer(zip, { lazyEntries: true }, (err, z) => (err ? reject(err) : resolve(z))),
  )
  const entries = new Map<string, { bytes: Buffer; stored: boolean }>()
  await new Promise<void>((resolve, reject) => {
    file.on('error', reject)
    file.on('end', resolve)
    file.on('entry', (entry: yauzl.Entry) => {
      file.openReadStream(entry, async (err, stream) => {
        if (err) return reject(err)
        const parts: Buffer[] = []
        for await (const part of stream) parts.push(part as Buffer)
        entries.set(entry.fileName, { bytes: Buffer.concat(parts), stored: entry.compressionMethod === 0 })
        file.readEntry()
      })
    })
    file.readEntry()
  })
  return entries
}

/** notes.json from a Backup. */
function notesJson(entries: Map<string, { bytes: Buffer }>) {
  const entry = entries.get('notes.json')
  expect(entry).toBeDefined()
  return JSON.parse(entry!.bytes.toString('utf8'))
}

describe('downloading a Backup', () => {
  it('is a zip named for the date, holding notes.json at format version 2 with every Note', async () => {
    const { app } = await startApp()
    const shopping = await createNote(app, 'Shopping', 'milk\neggs')
    expect((await pinNote(app, shopping)).statusCode).toBe(200)
    await createNote(app, 'Ideas', 'a boat')
    const archived = await createNote(app, 'Old plans', 'none')
    expect((await archiveNote(app, archived)).statusCode).toBe(200)

    const res = await app.inject({ method: 'GET', url: '/api/backup?date=2026-12-28' })

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/zip')
    expect(res.headers['content-disposition']).toContain('filename="fridge-notes-2026-12-28.zip"')
    const backup = notesJson(await unzip(res.rawPayload))
    expect(backup.version).toBe(2)
    const byTitle = new Map(backup.notes.map((n: { title: string }) => [n.title, n]))
    const stored = (await app.inject({ method: 'GET', url: `/api/notes/${shopping}` })).json()
    expect(byTitle.get('Shopping')).toEqual({
      title: 'Shopping',
      body: 'milk\neggs',
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
      archived: false,
      pinned: true,
      attachments: [],
    })
    expect(byTitle.get('Ideas')).toMatchObject({ body: 'a boat', archived: false, pinned: false })
    expect(byTitle.get('Old plans')).toMatchObject({ body: 'none', archived: true, pinned: false })
  })

  it('holds each complete Attachment as its own stored entry, byte for byte, with its metadata in notes.json', async () => {
    const { app } = await startApp()
    const noteId = await createNote(app, 'Receipts', 'see below')
    const pdf = randomBytes(2 * MiB + 123)
    // Over 1600 px wide, so it has a display variant, which a Backup leaves out.
    const jpeg = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#336699' } }).jpeg().toBuffer()
    const file = await attach(app, noteId, 'file', { filename: 'receipt.pdf', type: 'application/pdf', bytes: pdf })
    const image = await attach(app, noteId, 'image', { filename: 'fridge.jpg', type: 'image/jpeg', bytes: jpeg })
    expect(image.hasVariant).toBe(true)

    const entries = await unzip((await app.inject({ method: 'GET', url: '/api/backup' })).rawPayload)

    expect([...entries.keys()].sort()).toEqual([`attachments/${file.id}`, `attachments/${image.id}`, 'notes.json'])
    expect(entries.get(`attachments/${file.id}`)).toEqual({ bytes: pdf, stored: true })
    expect(entries.get(`attachments/${image.id}`)).toEqual({ bytes: jpeg, stored: true })
    const [note] = notesJson(entries).notes
    expect(note.attachments).toEqual([
      { id: file.id, kind: 'file', filename: 'receipt.pdf', mimeType: 'application/pdf', size: pdf.length, width: null, height: null },
      { id: image.id, kind: 'image', filename: 'fridge.jpg', mimeType: 'image/jpeg', size: jpeg.length, width: 2400, height: 1200 },
    ])
  })

  it('leaves out uploads that have not finished', async () => {
    let db!: Db
    const { app } = await startApp({ configureDatabase: (d) => (db = d) })
    const noteId = await createNote(app, 'Holiday', '')
    const done = await attach(app, noteId, 'file', { filename: 'done.txt', type: 'text/plain', bytes: Buffer.from('done') })
    // An upload still arriving, as the attachment store leaves it mid-stream.
    const { id: unfinished } = db
      .prepare(
        `INSERT INTO attachments (note_id, kind, filename, mime_type, size, created_at, status)
         VALUES (?, 'file', 'half.bin', 'application/octet-stream', 0, ?, 'uploading') RETURNING id`,
      )
      .get(noteId, new Date().toISOString()) as { id: number }
    db.prepare('INSERT INTO attachment_chunks (attachment_id, seq, data) VALUES (?, 0, ?)').run(unfinished, Buffer.from('half'))

    const entries = await unzip((await app.inject({ method: 'GET', url: '/api/backup' })).rawPayload)

    expect([...entries.keys()].sort()).toEqual([`attachments/${done.id}`, 'notes.json'])
    expect(notesJson(entries).notes[0].attachments.map((a: { id: number }) => a.id)).toEqual([done.id])
  })

  it('reads from one snapshot, so changes made while it downloads are in it completely or not at all', async () => {
    const { app } = await startApp()
    const plan = await createNote(app, 'Plan', 'before')
    const gone = await createNote(app, 'Gone', 'soon deleted')
    // Big enough that the download is still being written when the changes land.
    const bytes = randomBytes(24 * MiB)
    const big = await attach(app, gone, 'file', { filename: 'big.bin', type: 'application/octet-stream', bytes })
    const url = await app.listen({ port: 0, host: '127.0.0.1' })

    const res = await fetch(`${url}/api/backup`)
    expect(res.status).toBe(200)
    await saveNote(app, plan, { title: 'Plan', body: 'after' })
    await createNote(app, 'Later', '')
    expect((await app.inject({ method: 'DELETE', url: `/api/notes/${gone}` })).statusCode).toBe(200)
    const entries = await unzip(Buffer.from(await res.arrayBuffer()))

    const notes = notesJson(entries).notes as Array<{ title: string; body: string }>
    expect(notes.map((n) => n.title)).toEqual(['Plan', 'Gone'])
    expect(notes[0]!.body).toBe('before')
    expect(entries.get(`attachments/${big.id}`)!.bytes.equals(bytes)).toBe(true)
  })

  it('lets go of its snapshot when the download is cut off', async () => {
    let db!: Db
    const { app } = await startApp({ configureDatabase: (d) => (db = d) })
    const noteId = await createNote(app, 'Big', '')
    await attach(app, noteId, 'file', { filename: 'big.bin', type: 'application/octet-stream', bytes: randomBytes(24 * MiB) })
    const url = await app.listen({ port: 0, host: '127.0.0.1' })

    // A client that reads the first bytes, then drops the connection.
    await new Promise<void>((resolve, reject) => {
      const req = get(`${url}/api/backup`, (res) => {
        res.once('data', () => {
          req.destroy()
          resolve()
        })
      })
      req.on('error', reject)
    })
    await new Promise((resolve) => setTimeout(resolve, 200))
    // A checkpoint can't get past a reader still holding an older snapshot.
    await createNote(app, 'After', '')
    db.pragma('busy_timeout = 0')
    expect(db.pragma('wal_checkpoint(TRUNCATE)')).toEqual([{ busy: 0, log: 0, checkpointed: 0 }])
  })

  it('streams an Attachment over 512 MiB without holding it in memory', { timeout: 300_000 }, async () => {
    const { app, dataDir } = await startApp()
    const noteId = await createNote(app, 'Video', '')
    const url = await app.listen({ port: 0, host: '127.0.0.1' })
    const size = 520 * MiB
    const uploaded = createHash('sha256')
    const { id } = await uploadStreamed(url, noteId, size, (chunk) => uploaded.update(chunk))

    const baseline = process.memoryUsage().rss
    let peak = baseline
    const sampler = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 20)
    const zipPath = join(dataDir, 'download.zip')
    try {
      await new Promise<void>((resolve, reject) => {
        get(`${url}/api/backup`, (res) => {
          expect(res.statusCode).toBe(200)
          pipeline(res, createWriteStream(zipPath)).then(resolve, reject)
        }).on('error', reject)
      })
    } finally {
      clearInterval(sampler)
    }

    expect(peak - baseline).toBeLessThan(200 * MiB)
    expect(await entryHash(zipPath, `attachments/${id}`)).toBe(uploaded.digest('hex'))
  })
})

/** Uploads `size` bytes of a File over a real connection, a MiB at a time, passing each chunk to `seen`. */
function uploadStreamed(url: string, noteId: number, size: number, seen: (chunk: Buffer) => void): Promise<{ id: number }> {
  const boundary = '----fridge-notes-backup-boundary'
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="video.bin"\r\n` +
      'Content-Type: application/octet-stream\r\n\r\n',
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
  async function* body() {
    yield head
    for (let offset = 0; offset < size; offset += MiB) {
      const chunk = Buffer.alloc(Math.min(MiB, size - offset), offset / MiB)
      chunk.writeUInt32BE(offset, 0)
      seen(chunk)
      yield chunk
    }
    yield tail
  }
  return new Promise((resolve, reject) => {
    const req = request(
      `${url}/api/notes/${noteId}/attachments?kind=file`,
      { method: 'POST', headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } },
      async (res) => {
        let text = ''
        for await (const part of res) text += part
        if (res.statusCode === 201) resolve(JSON.parse(text))
        else reject(new Error(`upload failed: ${res.statusCode} ${text}`))
      },
    )
    req.on('error', reject)
    pipeline(Readable.from(body()), req).catch(reject)
  })
}

/** The SHA-256 of one entry of a zip on disk, read as a stream. */
async function entryHash(zipPath: string, name: string): Promise<string> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(zipPath, { lazyEntries: true }, (err, z) => (err ? reject(err) : resolve(z))),
  )
  try {
    return await new Promise<string>((resolve, reject) => {
      zip.on('error', reject)
      zip.on('end', () => reject(new Error(`no entry ${name}`)))
      zip.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName !== name) return zip.readEntry()
        zip.openReadStream(entry, (err, stream) => {
          if (err) return reject(err)
          const hash = createHash('sha256')
          stream.on('data', (part: Buffer) => hash.update(part))
          stream.on('end', () => resolve(hash.digest('hex')))
          stream.on('error', reject)
        })
      })
      zip.readEntry()
    })
  } finally {
    zip.close()
  }
}