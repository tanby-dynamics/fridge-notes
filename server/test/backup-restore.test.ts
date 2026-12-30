// Restoring a Backup (#55, #56): POST /api/restore?mode=… takes the zip as its
// body. Keep both adds every backed-up Note alongside the Notes already there;
// Keep existing skips the Duplicates; Replace if newer (#57) replaces a
// matching Note in place when its Duplicate was saved more recently; Replace everything
// (#58) deletes every Note there instead. A Note replaced in place keeps what
// the Restore overwrote as a Version (#72).
// A Restore applies completely or changes nothing.
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import yazl from 'yazl'
import {
  advanceClock,
  archiveNote,
  createNote,
  getLatestNote,
  listIds,
  MINUTE,
  multipart,
  pinNote,
  saveNote,
  startApp,
  startWithClock,
  tempDataDir,
  tick,
  versionOf,
  versionsOf,
} from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const MiB = 1024 * 1024

async function attach(app: App, noteId: number, kind: 'image' | 'file', file: { filename: string; type: string; bytes: Buffer }) {
  const res = await app.inject({ method: 'POST', url: `/api/notes/${noteId}/attachments?kind=${kind}`, ...multipart(file) })
  expect(res.statusCode).toBe(201)
  return res.json()
}

const save = (app: App, id: number, title: string, body: string) =>
  saveNote(app, id, { title, body })

const backupOf = async (app: App) => (await app.inject({ method: 'GET', url: '/api/backup' })).rawPayload

const restore = (app: App, zip: Buffer, mode = 'keep-both') =>
  app.inject({ method: 'POST', url: `/api/restore?mode=${mode}`, headers: { 'content-type': 'application/zip' }, payload: zip })

/** Every Note, Archived notes included, as the API returns it, oldest created first. */
async function allNotes(app: App) {
  const list = (await app.inject({ method: 'GET', url: '/api/notes?archived=include' })).json() as Array<{ id: number }>
  const notes = await Promise.all(list.map(async ({ id }) => (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()))
  return notes.reverse()
}

/** A zip of the given entries, built by hand to make broken Backups. */
function zipOf(entries: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new yazl.ZipFile()
  for (const [name, data] of Object.entries(entries)) zip.addBuffer(Buffer.from(data), name)
  zip.end()
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    zip.outputStream.on('data', (part: Buffer) => parts.push(part))
    zip.outputStream.on('end', () => resolve(Buffer.concat(parts)))
    zip.outputStream.on('error', reject)
  })
}

const notesJson = (notes: unknown[], version = 1) =>
  JSON.stringify({ version, createdAt: '2026-12-01T09:00:00.000Z', notes })

/** What an operator would see in the data directory and database after a Restore that failed. */
function leftovers(dataDir: string) {
  const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
  try {
    return {
      uploading: (db.prepare("SELECT count(*) AS n FROM attachments WHERE status = 'uploading'").get() as { n: number }).n,
      files: readdirSync(dataDir).filter((f) => !/^fridge-notes\.db(-wal|-shm)?$/.test(f)),
    }
  } finally {
    db.close()
  }
}

describe('restoring a Backup into an empty app', () => {
  it('reproduces every Note’s Title, text, times and archived state, and every Attachment byte for byte', async () => {
    const source = (await startApp()).app
    const shopping = await createNote(source, 'Shopping', 'milk')
    const pdf = randomBytes(2 * MiB + 17)
    const file = await attach(source, shopping, 'file', { filename: 'receipt.pdf', type: 'application/pdf', bytes: pdf })
    const jpeg = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#336699' } }).jpeg().toBuffer()
    const image = await attach(source, shopping, 'image', { filename: 'fridge.jpg', type: 'image/jpeg', bytes: jpeg })
    // Its own tokens, and one for an id that isn't its own, which is just text.
    expect((await save(source, shopping, 'Shopping', `milk [[attachment:${file.id}]]\n[[attachment:${image.id}]]\nsee [[attachment:999]]`)).statusCode).toBe(200)
    const archived = await createNote(source, 'Old plans', 'none')
    await archiveNote(source, archived)
    await createNote(source, '', 'untitled body')
    const before = await allNotes(source)

    const { app, dataDir } = await startApp()
    const res = await restore(app, await backupOf(source))

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ added: 3, replaced: 0, skipped: 0 })
    const after = (await allNotes(app)).filter((n) => n.title !== null || n.body !== '')
    const pick = (n: { title: string | null; body: string; createdAt: string; updatedAt: string; archived: boolean }) => ({
      title: n.title,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
      archived: n.archived,
    })
    expect(after.map(pick)).toEqual(before.map(pick))
    const restored = after.find((n) => n.title === 'Shopping')
    const [newFile, newImage] = restored.attachments
    expect(newFile).toMatchObject({ kind: 'file', filename: 'receipt.pdf', mimeType: 'application/pdf', size: pdf.length, hasVariant: false })
    expect(newImage).toMatchObject({ kind: 'image', filename: 'fridge.jpg', width: 2400, height: 1200, hasVariant: true })
    expect(restored.body).toBe(`milk [[attachment:${newFile.id}]]\n[[attachment:${newImage.id}]]\nsee [[attachment:999]]`)
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${newFile.id}` })).rawPayload.equals(pdf)).toBe(true)
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${newImage.id}` })).rawPayload.equals(jpeg)).toBe(true)
    const display = await app.inject({ method: 'GET', url: `/api/attachments/${newImage.id}/display` })
    expect(display.headers['content-type']).toBe('image/webp')
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })

  it('makes restored Notes, their Attachments’ filenames included, findable by search', async () => {
    const source = (await startApp()).app
    const id = await createNote(source, 'Holiday', 'pack the zebra towel')
    await attach(source, id, 'file', { filename: 'itinerary.pdf', type: 'application/pdf', bytes: Buffer.from('%PDF') })

    const { app } = await startApp()
    await restore(app, await backupOf(source))

    const [restored] = (await allNotes(app)).filter((n) => n.title === 'Holiday')
    expect(await listIds(app, 'zebra')).toEqual([restored.id])
    expect(await listIds(app, 'itinerary')).toEqual([restored.id])
  })
})

describe('restoring a Backup into an app that has Notes', () => {
  it('adds every backed-up Note, Duplicates too, and leaves the existing Notes unchanged', async () => {
    const source = (await startApp()).app
    await createNote(source, 'Shopping', 'from the backup')
    await createNote(source, 'Ideas', 'a boat')
    const zip = await backupOf(source)

    const { app } = await startApp()
    await tick()
    const mine = await createNote(app, 'shopping', 'mine')
    const before = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()

    const res = await restore(app, zip)

    expect(res.json()).toEqual({ added: 2, replaced: 0, skipped: 0 })
    expect((await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()).toEqual(before)
    const titles = (await allNotes(app)).map((n) => n.title)
    expect(titles.filter((t) => t?.toLowerCase() === 'shopping')).toHaveLength(2)
    expect(titles).toContain('Ideas')
  })

  it('in Keep existing, skips every Duplicate with its Attachments, adds the rest, and leaves the existing Notes unchanged', async () => {
    const source = (await startApp()).app
    const shopping = await createNote(source, 'Shopping', 'from the backup')
    await attach(source, shopping, 'file', { filename: 'list.txt', type: 'text/plain', bytes: Buffer.from('milk') })
    await createNote(source, '', 'untitled, from the backup')
    const { app, dataDir } = await startApp()
    // The same untitled Note, created at the same moment, is already here.
    await restore(app, await backupOf(source), 'keep-both')
    const untitled = (await allNotes(app)).find((n) => n.title === null && n.body !== '')
    await createNote(source, 'Ideas', 'a boat')
    await createNote(source, 'IDEAS', 'a bigger boat')
    const mine = await createNote(app, '  shopping ', 'mine')
    const before = await allNotes(app)

    const res = await restore(app, await backupOf(source), 'keep-existing')

    // Shopping and the untitled Note are skipped; both Ideas are added, as backed-up Notes never match each other.
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ added: 2, replaced: 0, skipped: 2 })
    const added = (await allNotes(app)).filter((n) => !before.some((b) => b.id === n.id))
    expect(added.map((n) => n.body)).toEqual(['a boat', 'a bigger boat'])
    for (const note of before) expect((await app.inject({ method: 'GET', url: `/api/notes/${note.id}` })).json()).toEqual(note)
    expect(before.map((n) => n.id)).toEqual(expect.arrayContaining([mine, untitled.id]))
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })

  it('is not an edit: the Latest edited note stays, unless a restored Note was saved more recently', async () => {
    const source = (await startApp()).app
    await createNote(source, 'Older', '')
    const older = await backupOf(source)

    const { app } = await startApp()
    await tick()
    const mine = await createNote(app, 'Mine', '')
    await restore(app, older)
    expect((await getLatestNote(app)).id).toBe(mine)

    await tick()
    await createNote(source, 'Newer', '')
    await restore(app, await backupOf(source))
    expect((await getLatestNote(app)).title).toBe('Newer')
  })

  it('keeps the Latest edited note when a restored Note was saved at the very same moment', async () => {
    const { app } = await startApp()
    const mine = await createNote(app, 'Mine', '')
    const { updatedAt } = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()
    const tied = { title: 'Tied', body: '', createdAt: updatedAt, updatedAt, archived: false, attachments: [] }

    expect((await restore(app, await zipOf({ 'notes.json': notesJson([tied]) }))).json()).toMatchObject({ added: 1 })

    expect((await getLatestNote(app)).id).toBe(mine)
  })
})

/** Rows and free pages left in the database, read directly. */
function storage(dataDir: string) {
  const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
  try {
    const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
    return {
      notes: count('notes'),
      attachments: count('attachments'),
      chunks: count('attachment_chunks'),
      freePages: db.pragma('freelist_count', { simple: true }) as number,
    }
  } finally {
    db.close()
  }
}

describe('a Replace everything Restore', () => {
  /** A source app with two Notes, one Archived, and an Attachment; and its Backup. */
  async function backedUpSource() {
    const source = (await startApp()).app
    const recipes = await createNote(source, 'Recipes', 'soup')
    await attach(source, recipes, 'file', { filename: 'soup.pdf', type: 'application/pdf', bytes: randomBytes(1000) })
    await tick()
    const old = await createNote(source, 'Old recipes', 'stew')
    await archiveNote(source, old)
    return { source, zip: await backupOf(source) }
  }

  /** An app holding Notes of its own, an Archived one included, with big Attachments. */
  async function appWithNotes(options: Parameters<typeof startApp>[0] = {}) {
    const started = await startApp(options)
    const { app } = started
    const mine = await createNote(app, 'Mine', 'zucchini')
    const big = await attach(app, mine, 'file', { filename: 'big.bin', type: 'application/octet-stream', bytes: randomBytes(3 * MiB) })
    const archived = await createNote(app, 'Put away', 'quince')
    await attach(app, archived, 'file', { filename: 'old.bin', type: 'application/octet-stream', bytes: randomBytes(2 * MiB) })
    await archiveNote(app, archived)
    return { ...started, mine, archived, big }
  }

  it('leaves exactly the Backup’s Notes and Attachments, deleting every Note there, Archived notes included', async () => {
    const { source, zip } = await backedUpSource()
    const before = await allNotes(source)
    const { app, dataDir, mine, archived, big } = await appWithNotes()

    const res = await restore(app, zip, 'replace-everything')

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ added: 2, replaced: 0, skipped: 0 })
    const after = await allNotes(app)
    const pick = (n: { title: string | null; body: string; createdAt: string; updatedAt: string; archived: boolean; attachments: Array<{ filename: string; size: number }> }) => ({
      title: n.title,
      body: n.body,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
      archived: n.archived,
      attachments: n.attachments.map((a) => ({ filename: a.filename, size: a.size })),
    })
    expect(after.map(pick)).toEqual(before.map(pick))
    for (const id of [mine, archived]) expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${big.id}` })).statusCode).toBe(404)
    expect(await listIds(app, 'zucchini')).toEqual([])
    expect(await listIds(app, 'soup')).toEqual([after[0].id])
    expect(storage(dataDir)).toMatchObject({ notes: 2, attachments: 1, chunks: 1 })
  })

  it('frees the deleted Notes’ space once it has committed', async () => {
    const { zip } = await backedUpSource()
    const { app, dataDir } = await appWithNotes()

    await restore(app, zip, 'replace-everything')

    expect(storage(dataDir).freePages).toBe(0)
  })

  it('moves a Device whose Current note was deleted to the Latest edited note', async () => {
    const { zip } = await backedUpSource()
    const { app, mine } = await appWithNotes()

    await restore(app, zip, 'replace-everything')

    // A Device asking for its Current note hears it's gone, and falls back to the Latest edited note.
    expect((await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).statusCode).toBe(404)
    expect((await getLatestNote(app)).title).toBe('Recipes')
  })

  it('that is refused leaves every Note and Attachment in place', async () => {
    const { app, dataDir } = await appWithNotes()
    const before = await allNotes(app)
    const rows = storage(dataDir)

    const res = await restore(app, await zipOf({ 'notes.json': '{ nope' }), 'replace-everything')

    expect(res.statusCode).toBe(400)
    expect(await allNotes(app)).toEqual(before)
    expect(storage(dataDir)).toEqual(rows)
  })

  it('that runs out of disk partway leaves every Note and Attachment in place', async () => {
    const source = (await startApp()).app
    const id = await createNote(source, 'Videos', '')
    await attach(source, id, 'file', { filename: 'one.bin', type: 'application/octet-stream', bytes: randomBytes(2 * MiB) })
    await attach(source, id, 'file', { filename: 'two.bin', type: 'application/octet-stream', bytes: randomBytes(4 * MiB) })
    const zip = await backupOf(source)
    let db!: Database.Database
    const { app, dataDir } = await appWithNotes({ configureDatabase: (d) => (db = d) })
    const before = await allNotes(app)
    const pageSize = db.pragma('page_size', { simple: true }) as number
    const pages = db.pragma('page_count', { simple: true }) as number
    db.pragma(`max_page_count = ${pages + Math.ceil((3 * MiB) / pageSize)}`)

    const res = await restore(app, zip, 'replace-everything')

    expect(res.statusCode).toBe(507)
    expect(await allNotes(app)).toEqual(before)
    expect(storage(dataDir)).toMatchObject({ notes: 2 })
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })

  it('that fails in its final transaction, after the deletes, leaves every Note and Attachment in place', async () => {
    const source = (await startApp()).app
    await createNote(source, 'Fine', '')
    await tick()
    await createNote(source, 'Poison', '')
    const zip = await backupOf(source)
    // Adding the second backed-up Note fails, after the existing Notes were deleted.
    const poison = (d: Database.Database) =>
      d.exec(`CREATE TEMP TRIGGER poison BEFORE INSERT ON notes WHEN NEW.title = 'Poison' BEGIN SELECT RAISE(ABORT, 'poisoned'); END`)
    const { app, dataDir } = await appWithNotes({ configureDatabase: poison })
    const before = await allNotes(app)
    const rows = storage(dataDir)

    const res = await restore(app, zip, 'replace-everything')

    expect(res.statusCode).toBe(500)
    expect(await allNotes(app)).toEqual(before)
    expect(storage(dataDir)).toMatchObject({ notes: rows.notes, attachments: rows.attachments, chunks: rows.chunks })
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })
})

describe('a Backup larger than MAX_UPLOAD_MB', () => {
  it('can be restored', async () => {
    const source = (await startApp()).app
    const id = await createNote(source, 'Big', '')
    const bytes = randomBytes(3 * MiB)
    await attach(source, id, 'file', { filename: 'big.bin', type: 'application/octet-stream', bytes })

    const { app } = await startApp({ env: { MAX_UPLOAD_MB: '1' } })
    const res = await restore(app, await backupOf(source))

    expect(res.statusCode).toBe(200)
    const [restored] = (await allNotes(app)).filter((n) => n.title === 'Big')
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${restored.attachments[0].id}` })).rawPayload.equals(bytes)).toBe(true)
  })
})

describe('a Restore that is refused or fails', () => {
  const note = (attachments: unknown[] = []) => ({
    title: 'From the backup',
    body: '',
    createdAt: '2026-01-01T09:00:00.000Z',
    updatedAt: '2026-01-01T09:00:00.000Z',
    archived: false,
    attachments,
  })
  const listAttachment = { id: 7, kind: 'file', filename: 'list.txt', mimeType: 'text/plain', size: 4, width: null, height: null }

  const refusals: Array<[string, () => Promise<Buffer>, RegExp]> = [
    ['a file that isn’t a zip', async () => Buffer.from('just some text'), /isn’t a backup/i],
    ['a zip with no notes.json', () => zipOf({ 'other.txt': 'hello' }), /isn’t a backup/i],
    ['a notes.json that isn’t JSON', () => zipOf({ 'notes.json': '{ nope' }), /isn’t a backup/i],
    ['a notes.json of the wrong shape', () => zipOf({ 'notes.json': JSON.stringify({ version: 1, notes: [{ title: 3 }] }) }), /isn’t a backup/i],
    ['a newer format version', () => zipOf({ 'notes.json': notesJson([note()], 3) }), /newer version of fridge-notes/i],
    ['a missing Attachment entry', () => zipOf({ 'notes.json': notesJson([note([listAttachment])]) }), /isn’t a backup/i],
  ]

  for (const [what, make, message] of refusals) {
    it(`refuses ${what} with a message, and changes nothing`, async () => {
      const { app, dataDir } = await startApp()
      const mine = await createNote(app, 'Mine', 'kept')
      const before = await allNotes(app)

      const res = await restore(app, await make())

      expect(res.statusCode).toBe(400)
      expect(res.json().message).toMatch(message)
      expect(await allNotes(app)).toEqual(before)
      expect(before.map((n) => n.id)).toContain(mine)
      expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
    })
  }

  it('restores a valid hand-made Backup, so the refusals above are about what they say', async () => {
    const { app } = await startApp()
    const res = await restore(app, await zipOf({ 'notes.json': notesJson([note([listAttachment])]), 'attachments/7': 'list' }))
    expect(res.json()).toEqual({ added: 1, replaced: 0, skipped: 0 })
  })

  it('leaves no temporary file behind a crash: the next start deletes it', async () => {
    const dataDir = tempDataDir()
    writeFileSync(join(dataDir, 'restore-0f8e2c1a.zip.tmp'), 'half a backup')
    writeFileSync(join(dataDir, 'restore-notes.txt'), 'not ours')

    await startApp({ dataDir })

    expect(leftovers(dataDir).files).toEqual(['restore-notes.txt'])
  })

  it('refuses a mode it doesn’t know', async () => {
    const { app } = await startApp()
    expect((await restore(app, await zipOf({ 'notes.json': notesJson([]) }), 'merge')).statusCode).toBe(400)
  })

  it('that runs out of disk partway changes no Note, and leaves no staged rows or temporary file', async () => {
    const source = (await startApp()).app
    const id = await createNote(source, 'Videos', '')
    await attach(source, id, 'file', { filename: 'one.bin', type: 'application/octet-stream', bytes: randomBytes(2 * MiB) })
    await attach(source, id, 'file', { filename: 'two.bin', type: 'application/octet-stream', bytes: randomBytes(4 * MiB) })
    const zip = await backupOf(source)

    let db!: Database.Database
    const { app, dataDir } = await startApp({ configureDatabase: (d) => (db = d) })
    await createNote(app, 'Mine', 'kept')
    const before = await allNotes(app)
    // Room for the first Attachment but not the second.
    const pageSize = db.pragma('page_size', { simple: true }) as number
    const pages = db.pragma('page_count', { simple: true }) as number
    db.pragma(`max_page_count = ${pages + Math.ceil((3 * MiB) / pageSize)}`)

    const res = await restore(app, zip)

    expect(res.statusCode).toBe(507)
    expect(await allNotes(app)).toEqual(before)
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })
})

describe('another Device', () => {
  it('can save a Note while a large Restore is running', async () => {
    const source = (await startApp()).app
    const id = await createNote(source, 'Big', '')
    for (let i = 0; i < 4; i++) {
      await attach(source, id, 'file', { filename: `part${i}.bin`, type: 'application/octet-stream', bytes: randomBytes(8 * MiB) })
    }
    const zip = await backupOf(source)

    const { app } = await startApp()
    const mine = await createNote(app, 'Mine', 'before')
    const order: string[] = []
    const restoring = restore(app, zip).then((res) => {
      order.push('restored')
      return res
    })
    // Saves while the Restore is staging Attachments, each answered at once.
    let saves = 0
    while (!order.includes('restored')) {
      const res = await save(app, mine, 'Mine', `save ${++saves}`)
      expect(res.statusCode).toBe(200)
      order.push('saved')
      await new Promise((resolve) => setTimeout(resolve, 5))
    }

    expect((await restoring).statusCode).toBe(200)
    expect(order.indexOf('saved')).toBeLessThan(order.indexOf('restored'))
    expect(order.filter((o) => o === 'saved').length).toBeGreaterThan(1)
  })
})

describe('restoring in Replace if newer', () => {
  /** A Backup of one Note, Shopping, saved after `mine` was, with an Attachment its body shows. */
  async function newerShopping(app: App) {
    const mine = await createNote(app, 'shopping', 'mine')
    const old = await attach(app, mine, 'file', { filename: 'old.txt', type: 'text/plain', bytes: Buffer.from('old') })
    expect((await save(app, mine, 'shopping', `mine [[attachment:${old.id}]]`)).statusCode).toBe(200)
    await tick()
    const source = (await startApp()).app
    const theirs = await createNote(source, 'Shopping', '')
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#993366' } }).png().toBuffer()
    const image = await attach(source, theirs, 'image', { filename: 'fridge.png', type: 'image/png', bytes: png })
    expect((await save(source, theirs, 'Shopping', `eggs\n[[attachment:${image.id}]]`)).statusCode).toBe(200)
    await archiveNote(source, theirs)
    return { mine, old, png, zip: await backupOf(source), backedUp: (await source.inject({ method: 'GET', url: `/api/notes/${theirs}` })).json() }
  }

  it('replaces a Duplicate saved less recently in place: same id, revision up, the backed-up text, times, archived state and Attachments', async () => {
    const { app, dataDir } = await startApp()
    const { mine, old, png, zip, backedUp } = await newerShopping(app)
    const before = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()

    const res = await restore(app, zip, 'replace-if-newer')

    // The source's empty Note, made when its only Note was archived, is added.
    expect(res.json()).toEqual({ added: 1, replaced: 1, skipped: 0 })
    const after = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()
    expect(after).toMatchObject({
      id: mine,
      title: 'Shopping',
      createdAt: before.createdAt,
      updatedAt: backedUp.updatedAt,
      revision: before.revision + 1,
      archived: true,
    })
    const [image] = after.attachments
    expect(after.attachments).toHaveLength(1)
    expect(image).toMatchObject({ kind: 'image', filename: 'fridge.png', width: 40, height: 30 })
    expect(after.body).toBe(`eggs\n[[attachment:${image.id}]]`)
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${image.id}` })).rawPayload.equals(png)).toBe(true)
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${old.id}` })).statusCode).toBe(404)
    expect((await allNotes(app)).filter((n) => n.title?.toLowerCase() === 'shopping')).toHaveLength(1)
    expect(await listIds(app, 'eggs')).toEqual([])
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })

  it('refuses, with 409 and the restored Note, a save from a Device that had the replaced Note open', async () => {
    const { app } = await startApp()
    const { mine, zip } = await newerShopping(app)
    const open = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()
    await restore(app, zip, 'replace-if-newer')

    const res = await app.inject({
      method: 'PUT',
      url: `/api/notes/${mine}`,
      payload: { title: 'shopping', body: 'typed on the open Device', baseRevision: open.revision },
    })

    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ id: mine, title: 'Shopping', revision: open.revision + 1 })
    expect(res.json().body).toMatch(/^eggs\n/)
  })

  it('makes the replaced Note findable by its new text and Attachments, and not by its old ones', async () => {
    const { app } = await startApp()
    const { mine, zip } = await newerShopping(app)
    // Unarchived, so the plain search finds it.
    await restore(app, zip, 'replace-if-newer')
    await app.inject({ method: 'POST', url: `/api/notes/${mine}/unarchive` })

    expect(await listIds(app, 'eggs')).toEqual([mine])
    expect(await listIds(app, 'fridge')).toEqual([mine])
    expect(await listIds(app, 'old')).toEqual([])
  })

  it('keeps a matching Note saved more recently than its Duplicate, and skips the Duplicate', async () => {
    const source = (await startApp()).app
    await createNote(source, 'Shopping', 'from the backup')
    const zip = await backupOf(source)
    const { app } = await startApp()
    await tick()
    const mine = await createNote(app, 'shopping', 'mine')
    const before = await allNotes(app)

    const res = await restore(app, zip, 'replace-if-newer')

    expect(res.json()).toEqual({ added: 0, replaced: 0, skipped: 1 })
    expect(await allNotes(app)).toEqual(before)
    expect(before.map((n) => n.id)).toContain(mine)
  })

  it('doesn’t make a replaced Note the Latest edited note when another was saved more recently', async () => {
    const { app } = await startApp()
    const { mine, zip } = await newerShopping(app)
    await tick()
    const latest = await createNote(app, 'Latest', '')
    await restore(app, zip, 'replace-if-newer')
    await app.inject({ method: 'POST', url: `/api/notes/${mine}/unarchive` })

    expect((await getLatestNote(app)).id).toBe(latest)
  })

  it('doesn’t make a replaced Note the Latest edited note when another was saved at the very same moment', async () => {
    const { app } = await startApp()
    const latest = await createNote(app, 'Latest', '')
    await tick()
    const mine = await createNote(app, 'Shopping', 'mine')
    await tick()
    const { updatedAt } = (await save(app, latest, 'Latest', 'saved last')).json()
    const theirs = { title: 'Shopping', body: 'theirs', createdAt: updatedAt, updatedAt, archived: false, attachments: [] }

    expect((await restore(app, await zipOf({ 'notes.json': notesJson([theirs]) }), 'replace-if-newer')).json()).toMatchObject({ replaced: 1 })

    expect((await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()).toMatchObject({ body: 'theirs', updatedAt })
    expect((await getLatestNote(app)).id).toBe(latest)
  })

  it('that runs out of disk partway leaves the would-be replacement and its Attachments unchanged', async () => {
    let db!: Database.Database
    const { app, dataDir } = await startApp({ configureDatabase: (d) => (db = d) })
    const mine = await createNote(app, 'Videos', 'mine')
    await attach(app, mine, 'file', { filename: 'mine.bin', type: 'application/octet-stream', bytes: randomBytes(1024) })
    await tick()
    const source = (await startApp()).app
    const theirs = await createNote(source, 'Videos', 'theirs')
    await attach(source, theirs, 'file', { filename: 'one.bin', type: 'application/octet-stream', bytes: randomBytes(2 * MiB) })
    await attach(source, theirs, 'file', { filename: 'two.bin', type: 'application/octet-stream', bytes: randomBytes(4 * MiB) })
    const zip = await backupOf(source)
    const before = await allNotes(app)
    const pageSize = db.pragma('page_size', { simple: true }) as number
    const pages = db.pragma('page_count', { simple: true }) as number
    db.pragma(`max_page_count = ${pages + Math.ceil((3 * MiB) / pageSize)}`)

    const res = await restore(app, zip, 'replace-if-newer')

    expect(res.statusCode).toBe(507)
    expect(await allNotes(app)).toEqual(before)
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })

  it('skips the Duplicate when another Device saves the matching Note while the Restore runs', async () => {
    const { app } = await startApp()
    const mine = await createNote(app, 'Big', 'mine')
    await tick()
    const source = (await startApp()).app
    const theirs = await createNote(source, 'Big', 'theirs')
    for (let i = 0; i < 4; i++) {
      await attach(source, theirs, 'file', { filename: `part${i}.bin`, type: 'application/octet-stream', bytes: randomBytes(8 * MiB) })
    }
    const zip = await backupOf(source)

    let done = false
    const restoring = restore(app, zip, 'replace-if-newer').finally(() => (done = true))
    // Saved while the Restore is staging, so it's now newer than its Duplicate.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(done).toBe(false)
    expect((await save(app, mine, 'Big', 'saved meanwhile')).statusCode).toBe(200)
    const res = await restoring

    expect(res.json()).toEqual({ added: 0, replaced: 0, skipped: 1 })
    expect((await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()).toMatchObject({ body: 'saved meanwhile', attachments: [] })
  })

  it('stops an upload to the replaced Note that is still arriving, so its Attachments are exactly the backed-up ones', async () => {
    const { app, dataDir } = await startApp()
    const { mine, zip } = await newerShopping(app)
    let release!: () => void
    const released = new Promise<void>((resolve) => (release = resolve))
    const { headers, payload } = multipart({ filename: 'late.txt', type: 'text/plain', bytes: Buffer.from('arriving late') })
    const half = payload.length - 10
    const uploading = app.inject({
      method: 'POST',
      url: `/api/notes/${mine}/attachments?kind=file`,
      headers,
      payload: Readable.from(
        (async function* () {
          yield payload.subarray(0, half)
          await released
          yield payload.subarray(half)
        })(),
      ),
    })
    while (leftovers(dataDir).uploading === 0) await tick()

    expect((await restore(app, zip, 'replace-if-newer')).json()).toMatchObject({ replaced: 1 })
    release()

    const late = await uploading
    expect(late.statusCode).toBe(409)
    expect(late.json().message).toMatch(/replaced by a restore/i)
    const after = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()
    expect(after.attachments.map((a: { filename: string }) => a.filename)).toEqual(['fridge.png'])
    expect(leftovers(dataDir)).toEqual({ uploading: 0, files: [] })
  })
})

describe('a Replace if newer Restore and Versions (#72)', () => {
  // Saved later than anything here, so it replaces its Duplicate.
  const LATER = '2099-01-01T09:00:00.000Z'
  const newerZip = (body: string) =>
    zipOf({ 'notes.json': notesJson([{ title: 'Shopping', body, createdAt: LATER, updatedAt: LATER, archived: false, attachments: [] }]) })


  /** Shopping, whose body shows a File of its own. */
  async function shoppingWithFile(app: App) {
    const mine = await createNote(app, 'Shopping', 'milk')
    const file = await attach(app, mine, 'file', { filename: 'list.txt', type: 'text/plain', bytes: Buffer.from('list') })
    expect((await save(app, mine, 'Shopping', `milk\n[[attachment:${file.id}]]`)).statusCode).toBe(200)
    return { mine, file }
  }

  it('keeps the Title and text from before the Restore as a Version, whatever the time', async () => {
    const { app } = await startApp()
    const { mine, file } = await shoppingWithFile(app)

    expect((await restore(app, await newerZip('eggs'), 'replace-if-newer')).json()).toMatchObject({ replaced: 1 })

    const versions = await versionsOf(app, mine)
    expect(versions).toHaveLength(1)
    expect((await versionOf(app, mine, versions[0]!.id)).json()).toMatchObject({ title: 'Shopping', body: `milk\n[[attachment:${file.id}]]` })
  })

  it('keeps a Version whose reference to an Attachment the Restore deleted is plain text', async () => {
    const { app } = await startApp()
    const { mine, file } = await shoppingWithFile(app)

    await restore(app, await newerZip('eggs'), 'replace-if-newer')

    // The token stays in the Version, but the Attachment is gone, so it isn't
    // one of the Note's own: like any token for an id that isn't, it's text.
    const [version] = await versionsOf(app, mine)
    expect((await versionOf(app, mine, version!.id)).json().body).toContain(`[[attachment:${file.id}]]`)
    expect((await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json().attachments).toEqual([])
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${file.id}` })).statusCode).toBe(404)
  })

  it('keeps no Version identical to the one before it', async () => {
    const { app } = await startWithClock()
    const mine = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await save(app, mine, 'Shopping', 'eggs')
    // Back to "milk", which is what the Version holds.
    await save(app, mine, 'Shopping', 'milk')

    expect((await restore(app, await newerZip('bread'), 'replace-if-newer')).json()).toMatchObject({ replaced: 1 })

    expect(await versionsOf(app, mine)).toHaveLength(1)
  })

  it('that fails keeps no Version', async () => {
    let db!: Database.Database
    const { app } = await startApp({ configureDatabase: (d) => (db = d) })
    const { mine } = await shoppingWithFile(app)
    // Deleting the replaced Note's old Attachments fails, after it was replaced.
    db.exec(`CREATE TEMP TRIGGER poison BEFORE DELETE ON attachments WHEN OLD.note_id = ${mine} BEGIN SELECT RAISE(ABORT, 'poisoned'); END`)
    const before = (await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()

    const res = await restore(app, await newerZip('eggs'), 'replace-if-newer')

    expect(res.statusCode).toBe(500)
    expect((await app.inject({ method: 'GET', url: `/api/notes/${mine}` })).json()).toEqual(before)
    expect(await versionsOf(app, mine)).toEqual([])
  })

  it('adds a Note with no Duplicate here with no Versions', async () => {
    const { app } = await startApp()

    expect((await restore(app, await newerZip('eggs'), 'replace-if-newer')).json()).toMatchObject({ added: 1 })

    const [added] = await listIds(app, 'eggs')
    expect(await versionsOf(app, added!)).toEqual([])
  })
})

describe('Pinned notes in a Backup (#78)', () => {
  /** Whether each Note, by Title, is pinned and archived, Archived notes included. */
  const pins = async (app: App) =>
    Object.fromEntries((await allNotes(app)).filter((n) => n.title !== null).map((n) => [n.title, { pinned: n.pinned, archived: n.archived }]))

  it('come back pinned from a round trip, and the rest unpinned, Pinned notes first in the list', async () => {
    const source = (await startApp()).app
    const wifi = await createNote(source, 'Wi-Fi', 'hunter2')
    await pinNote(source, wifi)
    await tick()
    await createNote(source, 'Shopping', 'milk')

    const { app } = await startApp()
    expect((await restore(app, await backupOf(source))).json()).toEqual({ added: 2, replaced: 0, skipped: 0 })

    expect(await pins(app)).toEqual({ 'Wi-Fi': { pinned: true, archived: false }, Shopping: { pinned: false, archived: false } })
    const [first] = await listIds(app)
    expect((await app.inject({ method: 'GET', url: `/api/notes/${first}` })).json().title).toBe('Wi-Fi')
  })

  /** A backed-up Note, in format version 2. */
  const backedUp = (title: string, { pinned = false, archived = false, at = '2026-12-01T09:00:00.000Z' } = {}) =>
    ({ title, body: '', createdAt: at, updatedAt: at, archived, pinned, attachments: [] })

  it('come back unpinned from a Backup in format version 1, which didn’t record pins', async () => {
    const { app } = await startApp()
    const { pinned: _, ...v1 } = backedUp('Wi-Fi')

    expect((await restore(app, await zipOf({ 'notes.json': notesJson([v1], 1) }))).json()).toMatchObject({ added: 1 })

    expect(await pins(app)).toEqual({ 'Wi-Fi': { pinned: false, archived: false } })
  })

  it('refuses a notes.json at format version 2 that doesn’t say whether a Note is pinned', async () => {
    const { app } = await startApp()
    const { pinned: _, ...unsaid } = backedUp('Wi-Fi')

    const res = await restore(app, await zipOf({ 'notes.json': notesJson([unsaid], 2) }))

    expect(res.statusCode).toBe(400)
    expect(res.json().message).toMatch(/isn’t a backup/i)
  })

  it('restore a Note marked both pinned and archived archived and unpinned, in every mode', async () => {
    for (const mode of ['keep-both', 'keep-existing', 'replace-everything']) {
      const { app } = await startApp()
      const res = await restore(app, await zipOf({ 'notes.json': notesJson([backedUp('Old Wi-Fi', { pinned: true, archived: true })], 2) }), mode)

      expect(res.statusCode).toBe(200)
      expect(await pins(app)).toEqual({ 'Old Wi-Fi': { pinned: false, archived: true } })
    }
  })

  it('are added pinned as they were in Keep both and Keep existing', async () => {
    for (const mode of ['keep-both', 'keep-existing']) {
      const { app } = await startApp()
      const zip = await zipOf({ 'notes.json': notesJson([backedUp('Wi-Fi', { pinned: true }), backedUp('Shopping')], 2) })

      expect((await restore(app, zip, mode)).json()).toMatchObject({ added: 2 })

      expect(await pins(app)).toEqual({ 'Wi-Fi': { pinned: true, archived: false }, Shopping: { pinned: false, archived: false } })
    }
  })

  it('in Replace everything, are all restored pinned as they were, whatever was pinned here', async () => {
    const { app } = await startApp()
    await pinNote(app, await createNote(app, 'Mine', ''))
    const zip = await zipOf({ 'notes.json': notesJson([backedUp('Wi-Fi', { pinned: true }), backedUp('Shopping')], 2) })

    expect((await restore(app, zip, 'replace-everything')).json()).toMatchObject({ added: 2 })

    expect(await pins(app)).toEqual({ 'Wi-Fi': { pinned: true, archived: false }, Shopping: { pinned: false, archived: false } })
  })

  it('in Replace if newer, take the pin from the backed-up copy, so it can pin or unpin the existing Note', async () => {
    const { app } = await startApp()
    const wifi = await createNote(app, 'Wi-Fi', 'old password')
    const bins = await createNote(app, 'Bins', 'old days')
    const keys = await createNote(app, 'Keys', 'old hook')
    await pinNote(app, bins)
    await pinNote(app, keys)
    const later = '2099-01-01T00:00:00.000Z'
    const zip = await zipOf({
      'notes.json': notesJson(
        [
          backedUp('Wi-Fi', { pinned: true, at: later }),
          backedUp('Bins', { at: later }),
          backedUp('Keys', { pinned: true, archived: true, at: later }),
        ],
        2,
      ),
    })

    expect((await restore(app, zip, 'replace-if-newer')).json()).toEqual({ added: 0, replaced: 3, skipped: 0 })

    expect(await pins(app)).toEqual({
      'Wi-Fi': { pinned: true, archived: false },
      Bins: { pinned: false, archived: false },
      Keys: { pinned: false, archived: true },
    })
    expect(new Set(await listIds(app))).toEqual(new Set([wifi, bins]))
  })
})