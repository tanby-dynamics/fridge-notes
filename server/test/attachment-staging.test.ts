// Staging Attachments for a Restore (#55), through the Attachment store's
// interface with a mocked clock. A Staging writes Attachments' bytes before
// their Notes exist, then makes them Attachments of those Notes inside the
// caller's transaction. The abandoned-upload sweep leaves a running Staging's
// rows alone however long it takes, and cleans up after one a crash cut off.
import Fastify from 'fastify'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAttachmentStore, StagedAttachmentLostError } from '../src/attachments/store.js'
import type { Db } from '../src/db/database.js'
import { migrations } from '../src/db/migrations/index.js'
import { openUpgradedDatabase } from '../src/db/upgrade.js'
import { createNotesStore } from '../src/notes/store.js'
import { tempDataDir } from './harness.js'

const MINUTE = 60_000
const MiB = 1024 * 1024
const log = Fastify().log

let clock: number
let closeDb: () => void

beforeEach(() => {
  clock = Date.parse('2026-12-01T09:00:00Z')
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
})

afterEach(() => {
  vi.useRealTimers()
  closeDb()
})

function setUp() {
  const { db } = openUpgradedDatabase(tempDataDir(), migrations, log)
  closeDb = () => db.close()
  const notes = createNotesStore(db)
  const store = createAttachmentStore(db, { log, now: () => new Date(clock) })
  /** The same database as a restarted server would see it: a new store, with no memory of the old one's Stagings. */
  const restarted = () => createAttachmentStore(db, { log, now: () => new Date(clock) })
  return { db, notes, store, restarted }
}

async function* bytesOf(...parts: string[]) {
  for (const part of parts) yield Buffer.from(part)
}

const uploadingRows = (db: Db) =>
  (db.prepare("SELECT count(*) AS n FROM attachments WHERE status = 'uploading'").get() as { n: number }).n
const chunkRows = (db: Db) => (db.prepare('SELECT count(*) AS n FROM attachment_chunks').get() as { n: number }).n

describe('a Staging', () => {
  it('makes its staged bytes Attachments of a Note inside the caller’s transaction, not before', async () => {
    const { db, notes, store } = setUp()
    const noteId = notes.create().id
    const staging = store.startStaging()

    const id = await staging.stage({ kind: 'file', filename: 'list.txt', mimeType: 'text/plain' }, bytesOf('milk ', 'eggs'))

    expect(store.get(id)).toBeUndefined()
    expect(store.list(noteId)).toEqual([])
    db.transaction(() => staging.complete(id, noteId))()
    staging.close()
    expect(store.list(noteId)).toEqual([expect.objectContaining({ id, noteId, filename: 'list.txt', size: 9, kind: 'file' })])
    const read: Buffer[] = []
    for await (const chunk of store.read(id)) read.push(chunk)
    expect(Buffer.concat(read).toString()).toBe('milk eggs')
  })

  it('makes an Image’s display variant and reads its size while staging', async () => {
    const { db, notes, store } = setUp()
    const noteId = notes.create().id
    const jpeg = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#336699' } }).jpeg().toBuffer()
    const staging = store.startStaging()

    const id = await staging.stage({ kind: 'image', filename: 'fridge.jpg', mimeType: 'image/jpeg' }, (async function* () { yield jpeg })())
    db.transaction(() => staging.complete(id, noteId))()
    staging.close()

    expect(store.get(id)).toMatchObject({ width: 2400, height: 1200, hasVariant: true })
  })

  it('is never swept while it runs, however long it takes', async () => {
    const { db, notes, store } = setUp()
    const noteId = notes.create().id
    const staging = store.startStaging()
    const id = await staging.stage({ kind: 'file', filename: 'early.txt', mimeType: 'text/plain' }, bytesOf('first'))

    clock += 5 * 60 * MINUTE
    const stop = store.startSweeping()
    vi.advanceTimersByTime(15 * MINUTE)
    stop()

    db.transaction(() => staging.complete(id, noteId))()
    staging.close()
    expect(store.get(id)).toMatchObject({ filename: 'early.txt' })
  })

  it('deletes what it staged when it closes without completing it', async () => {
    const { db, store } = setUp()
    const staging = store.startStaging()
    await staging.stage({ kind: 'file', filename: 'a.bin', mimeType: 'application/octet-stream' }, bytesOf('x'.repeat(MiB + 1)))
    await staging.stage({ kind: 'file', filename: 'b.bin', mimeType: 'application/octet-stream' }, bytesOf('y'))

    staging.close()

    expect(uploadingRows(db)).toBe(0)
    expect(chunkRows(db)).toBe(0)
  })

  it('deletes the row of an Attachment whose bytes fail partway', async () => {
    const { db, store } = setUp()
    const staging = store.startStaging()
    async function* failing() {
      yield Buffer.alloc(2 * MiB)
      throw new Error('the zip entry broke')
    }

    await expect(staging.stage({ kind: 'file', filename: 'c.bin', mimeType: 'application/octet-stream' }, failing())).rejects.toThrow(
      'the zip entry broke',
    )

    expect(uploadingRows(db)).toBe(0)
    staging.close()
  })

  it('refuses to complete a staged row that has gone, so the caller’s transaction rolls back', async () => {
    const { db, notes, store, restarted } = setUp()
    const noteId = notes.create().id
    const staging = store.startStaging()
    const id = await staging.stage({ kind: 'file', filename: 'gone.txt', mimeType: 'text/plain' }, bytesOf('gone'))
    clock += 61 * MINUTE
    restarted().startSweeping()()

    const title = 'Not added'
    expect(() =>
      db.transaction(() => {
        notes.save(noteId, { title, body: '' }, notes.get(noteId)!.revision)
        staging.complete(id, noteId)
      })(),
    ).toThrow(StagedAttachmentLostError)
    expect(notes.get(noteId)!.title).toBeNull()
    staging.close()
  })
})

describe('the sweep after a crash cut a Staging off', () => {
  it('deletes its rows once they are over an hour old, and keeps them until then', async () => {
    const dataDir = tempDataDir()
    const first = openUpgradedDatabase(dataDir, migrations, log).db
    const crashed = createAttachmentStore(first, { log, now: () => new Date(clock) }).startStaging()
    await crashed.stage({ kind: 'file', filename: 'orphan.bin', mimeType: 'application/octet-stream' }, bytesOf('orphan'))
    first.close() // the process died: the Staging never closed

    const { db } = openUpgradedDatabase(dataDir, migrations, log)
    closeDb = () => db.close()
    const store = createAttachmentStore(db, { log, now: () => new Date(clock) })
    clock += 59 * MINUTE
    store.startSweeping()()
    expect(uploadingRows(db)).toBe(1)

    clock += 2 * MINUTE
    store.startSweeping()()
    expect(uploadingRows(db)).toBe(0)
    expect(chunkRows(db)).toBe(0)
  })
})
