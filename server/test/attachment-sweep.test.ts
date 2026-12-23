// The abandoned-upload sweep, through the Attachment store's interface with a
// mocked clock. Uploads still 'uploading' an hour after they started are
// deleted at startup and every 15 minutes; newer ones carry on.
import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAttachmentStore, NoteDeletedError, UploadAbandonedError } from '../src/attachments/store.js'
import { migrations } from '../src/db/migrations/index.js'
import { openUpgradedDatabase } from '../src/db/upgrade.js'
import { createNotesStore } from '../src/notes/store.js'
import { tempDataDir } from './harness.js'

const MINUTE = 60_000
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
  const noteId = notes.create().id
  const store = createAttachmentStore(db, { log, now: () => new Date(clock) })

  /** An upload whose bytes keep coming only when `finish` is called. */
  async function startUpload(filename: string) {
    let started!: () => void
    let finish!: () => void
    const begun = new Promise<void>((r) => (started = r))
    const gate = new Promise<void>((r) => (finish = r))
    async function* bytes() {
      started() // the upload has begun: its row exists
      yield Buffer.from('first part ')
      await gate
      yield Buffer.from('second part')
    }
    const done = store.upload({ noteId, kind: 'file', filename, mimeType: 'text/plain' }, bytes())
    done.catch(() => {}) // asserted on later
    await begun
    return { done, finish }
  }

  return { store, notes, noteId, startUpload }
}

describe('the abandoned-upload sweep', () => {
  it('at startup, removes uploads started over an hour ago and keeps newer ones', async () => {
    const { store, noteId, startUpload } = setUp()
    const old = await startUpload('old.txt')
    clock += 50 * MINUTE
    const recent = await startUpload('recent.txt')
    clock += 11 * MINUTE // old is 61 minutes in, recent 11

    const stop = store.startSweeping()
    old.finish()
    recent.finish()

    await expect(old.done).rejects.toBeInstanceOf(UploadAbandonedError)
    const kept = await recent.done
    expect(kept).toMatchObject({ filename: 'recent.txt', size: 'first part second part'.length })
    expect(store.list(noteId).map((a) => a.filename)).toEqual(['recent.txt'])
    stop()
  })

  it('runs again every 15 minutes', async () => {
    const { store, noteId, startUpload } = setUp()
    const stop = store.startSweeping()
    const upload = await startUpload('stalled.txt')

    clock += 59 * MINUTE
    vi.advanceTimersByTime(15 * MINUTE) // a sweep at 59 minutes keeps it
    clock += 2 * MINUTE
    vi.advanceTimersByTime(15 * MINUTE) // the next, at 61 minutes, doesn't
    upload.finish()

    await expect(upload.done).rejects.toBeInstanceOf(UploadAbandonedError)
    expect(store.list(noteId)).toEqual([])
    stop()
  })

  it('keeps an upload that is exactly an hour old', async () => {
    const { store, startUpload } = setUp()
    const upload = await startUpload('on-the-hour.txt')
    clock += 60 * MINUTE

    store.startSweeping()()
    upload.finish()

    await expect(upload.done).resolves.toMatchObject({ filename: 'on-the-hour.txt' })
  })
})

describe('an upload whose Note is deleted while it arrives', () => {
  it('fails saying the Note was deleted, not that the upload was abandoned', async () => {
    const { store, notes, noteId, startUpload } = setUp()
    const upload = await startUpload('manual.txt')

    notes.delete(noteId)
    upload.finish()

    await expect(upload.done).rejects.toBeInstanceOf(NoteDeletedError)
    await expect(upload.done).rejects.toMatchObject({ statusCode: 404, message: expect.stringMatching(/note was deleted/) })
    expect(store.list(noteId)).toEqual([])
  })
})
