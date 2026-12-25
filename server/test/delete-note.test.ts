// Deleting a Note through the HTTP API (#26): its Attachments go with it, and
// there is always exactly one Current note afterwards.
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const MiB = 1024 * 1024

/** One multipart/form-data body holding a single file part. */
function multipart(file: { filename: string; bytes: Buffer }) {
  const boundary = '----fridge-notes-test-boundary'
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${file.filename}"\r\n` +
    `Content-Type: application/octet-stream\r\n\r\n`
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  }
}

async function createNote(app: App, title: string, body = '') {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title, body } })
  return id as number
}

const current = async (app: App) => (await app.inject({ method: 'GET', url: '/api/current' })).json()
const deleteNote = (app: App, id: number) => app.inject({ method: 'DELETE', url: `/api/notes/${id}` })
const listIds = async (app: App, q?: string) =>
  (await app.inject({ method: 'GET', url: q ? `/api/notes?q=${encodeURIComponent(q)}` : '/api/notes' }))
    .json()
    .map((n: { id: number }) => n.id)

async function upload(app: App, noteId: number, filename: string, size: number) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/notes/${noteId}/attachments?kind=file`,
    ...multipart({ filename, bytes: Buffer.alloc(size, 7) }),
  })
  expect(res.statusCode).toBe(201)
  return res.json().id as number
}

/**
 * Storage facts no API response can show (chunk rows left behind, free pages
 * not handed back), read through a second connection.
 */
function storage(dataDir: string) {
  const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
  try {
    return {
      chunks: db.prepare('SELECT count(*) FROM attachment_chunks').pluck().get() as number,
      freePages: db.pragma('freelist_count', { simple: true }) as number,
    }
  } finally {
    db.close()
  }
}

describe('deleting a Note', () => {
  it('takes its Attachments, their chunks and its search row with it, and gives the space back', async () => {
    const { app, dataDir } = await startApp()
    const keep = await createNote(app, 'Kept', 'nothing to see')
    await upload(app, keep, 'kept-receipt.txt', 10)
    const doomed = await createNote(app, 'Boiler', 'settings for the boiler')
    const attachments = [await upload(app, doomed, 'boiler-manual.pdf', 3 * MiB), await upload(app, doomed, 'photo.bin', 100)]

    const res = await deleteNote(app, doomed)

    expect(res.statusCode).toBe(200)
    for (const id of attachments) {
      expect((await app.inject({ method: 'GET', url: `/api/attachments/${id}` })).statusCode).toBe(404)
    }
    expect((await app.inject({ method: 'GET', url: `/api/notes/${doomed}` })).statusCode).toBe(404)
    expect(await listIds(app)).not.toContain(doomed)
    expect(await listIds(app, 'boiler')).toEqual([])
    expect(await listIds(app, 'manual')).toEqual([])
    // Only the kept Note's one chunk is left, and the freed pages went back to the filesystem.
    expect(storage(dataDir)).toEqual({ chunks: 1, freePages: 0 })
  })

  it('returns 404 for a Note that does not exist, and changes nothing', async () => {
    const { app } = await startApp()
    const before = await current(app)

    expect((await deleteNote(app, 999)).statusCode).toBe(404)

    expect((await current(app)).id).toBe(before.id)
  })
})

// updated_at has millisecond resolution; a tick keeps one edit clearly after another.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('what a delete returns: the Note the deleting Device shows next', () => {
  it('is the Latest edited remaining Note, not the newest created', async () => {
    const { app } = await startApp()
    const early = await createNote(app, 'Created early')
    await tick()
    const newest = await createNote(app, 'Created last')
    await tick()
    const doomed = await createNote(app, 'Doomed')
    await tick()
    await app.inject({ method: 'PUT', url: `/api/notes/${early}`, payload: { title: 'Edited last', body: 'kept' } })

    const res = await deleteNote(app, doomed)

    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ id: early, title: 'Edited last', body: 'kept', attachments: [] })
    expect(await listIds(app)).toContain(newest)
    expect(await listIds(app)).not.toContain(doomed)
  })

  it('leaves the shared Current note alone when a Note that is not it is deleted', async () => {
    const { app } = await startApp()
    const older = (await current(app)).id
    const other = await createNote(app, 'Other')
    await app.inject({ method: 'PUT', url: '/api/current', payload: { id: older } })

    await deleteNote(app, other)

    expect((await current(app)).id).toBe(older)
  })

  it('is one new empty Note when the only Note is deleted', async () => {
    const { app } = await startApp()
    const only = await createNote(app, 'Only one', 'some text')
    await deleteNote(app, (await listIds(app)).find((id: number) => id !== only))

    const res = await deleteNote(app, only)

    const fresh = res.json()
    expect(fresh).toMatchObject({ title: null, body: '', attachments: [] })
    expect(fresh.id).not.toBe(only)
    expect((await current(app)).id).toBe(fresh.id)
    expect(await listIds(app)).toEqual([fresh.id])
  })
})
