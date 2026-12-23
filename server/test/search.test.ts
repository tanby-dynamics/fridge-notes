// Search across Notes (#25), through GET /api/notes?q=: word-prefix matching
// with every word required, over Titles, body text and Attachment filenames.
import Fastify from 'fastify'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { migrations } from '../src/db/migrations/index.js'
import { openUpgradedDatabase } from '../src/db/upgrade.js'
import { rebuildSearchIndex } from '../src/search/index.js'
import { startApp, tempDataDir } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

interface SnippetPart {
  text: string
  match?: true
}
interface Hit {
  id: number
  title: string | null
  preview: string
  createdAt: string
  snippet: SnippetPart[]
}

/** Creation times are stored to the millisecond; waiting keeps them distinct. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

async function noteWith(app: App, content: { title: string | null; body: string }): Promise<number> {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  const res = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: content })
  expect(res.statusCode).toBe(200)
  await tick()
  return id
}

async function search(app: App, q: string): Promise<Hit[]> {
  const res = await app.inject({ method: 'GET', url: '/api/notes', query: { q } })
  expect(res.statusCode).toBe(200)
  return res.json()
}

const ids = (hits: Hit[]) => hits.map((h) => h.id)

const BOUNDARY = '----fridge-notes-search-test'

/** A multipart/form-data body holding one file part, split so the last bytes can be held back. */
function multipart(filename: string, bytes = Buffer.from('some bytes')) {
  const head =
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    'Content-Type: application/octet-stream\r\n\r\n'
  return Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${BOUNDARY}--\r\n`)])
}

function uploadTo(app: App, noteId: number, payload: Buffer | PassThrough) {
  return app.inject({
    method: 'POST',
    url: `/api/notes/${noteId}/attachments?kind=file`,
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload,
  })
}

async function upload(app: App, noteId: number, filename: string): Promise<number> {
  const res = await uploadTo(app, noteId, multipart(filename))
  expect(res.statusCode).toBe(201)
  return res.json().id
}

describe('searching', () => {
  it('matches the beginnings of words and needs every word', async () => {
    const { app } = await startApp()
    const both = await noteWith(app, { title: 'Shopping', body: 'milk and eggs' })
    await noteWith(app, { title: 'Just one', body: 'milk' })
    await noteWith(app, { title: null, body: 'a family of emus' })

    expect(ids(await search(app, 'mil egg'))).toEqual([both])
  })

  it('ignores accents, both ways', async () => {
    const { app } = await startApp()
    const accented = await noteWith(app, { title: 'Café on the corner', body: '' })
    const plain = await noteWith(app, { title: null, body: 'meet at the cafe' })

    expect(ids(await search(app, 'cafe'))).toEqual([plain, accented])
    expect(ids(await search(app, 'Café'))).toEqual([plain, accented])
  })

  it('keeps results newest created first, however they were edited', async () => {
    const { app } = await startApp()
    const oldest = await noteWith(app, { title: 'Bins', body: 'recycling on tuesday' })
    const middle = await noteWith(app, { title: null, body: 'recycling centre hours' })
    const newest = await noteWith(app, { title: 'Recycling', body: '' })
    await app.inject({ method: 'PUT', url: `/api/notes/${oldest}`, payload: { title: 'Bins', body: 'recycling on wednesday' } })

    expect(ids(await search(app, 'recyc'))).toEqual([newest, middle, oldest])
  })

  it('treats what was typed as words, never as query syntax', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: null, body: 'AND OR NOT "quoted" col:umn' })

    for (const q of ['AND', 'OR', 'NOT', '"quoted', 'col:umn', 'umn*', '(not']) {
      expect(ids(await search(app, q)), q).toEqual([id])
    }
    expect(await search(app, '"')).toEqual([])
  })

  it('returns the whole list for an empty query', async () => {
    const { app } = await startApp()
    await noteWith(app, { title: 'Anything', body: '' })
    await noteWith(app, { title: 'Something else', body: '' })

    expect(await search(app, '  ')).toHaveLength(2)
  })
})

/** The snippet as text, with matches in [brackets]. */
function marked(hit: Hit | undefined): string {
  expect(hit).toBeDefined()
  return hit!.snippet.map((p) => (p.match ? `[${p.text}]` : p.text)).join('')
}

describe('a result’s snippet', () => {
  it('is one line of the body with the matching words highlighted', async () => {
    const { app } = await startApp()
    await noteWith(app, { title: 'Shopping', body: 'bread\nmilk and eggs\nbutter' })

    const [hit] = await search(app, 'mil egg')

    expect(marked(hit)).toBe('bread [milk] and [eggs] butter')
  })

  it('is from the Title when only the Title matched', async () => {
    const { app } = await startApp()
    await noteWith(app, { title: 'Wi-Fi for guests', body: 'ask at the door' })

    const [hit] = await search(app, 'guest')

    expect(marked(hit)).toBe('Wi-Fi for [guests]')
  })

  it('is cut down to a few words around the match in a long body', async () => {
    const { app } = await startApp()
    await noteWith(app, { title: null, body: `${'before '.repeat(50)}needle ${'after '.repeat(50)}` })

    const [hit] = await search(app, 'needle')

    expect(marked(hit)).toMatch(/^…(before )+\[needle\]( after)+…$/)
    expect(marked(hit).length).toBeLessThan(120)
  })
})

describe('Attachment filenames', () => {
  it('find a Note matched only by a filename, with the filename as its snippet', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: 'Boiler', body: 'settings are on the side' })
    const attachment = await upload(app, id, 'boiler-manual.pdf')
    await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title: 'Boiler', body: `settings are on the side\n[[attachment:${attachment}]]` },
    })

    const hits = await search(app, 'manual')

    expect(ids(hits)).toEqual([id])
    expect(marked(hits[0])).toBe('boiler-[manual].pdf')
  })

  it('stay searchable after their token is removed from the text', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: null, body: '' })
    const attachment = await upload(app, id, 'warranty.pdf')
    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: null, body: `[[attachment:${attachment}]]` } })
    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: null, body: 'gone now' } })

    expect(ids(await search(app, 'warranty'))).toEqual([id])
  })

  it('become searchable when the upload completes, without changing the Note’s revision', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: null, body: '' })
    const before = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()

    await upload(app, id, 'receipt-fridge.jpg')

    expect(ids(await search(app, 'receipt'))).toEqual([id])
    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json().revision).toBe(before.revision)
  })

  it('are not searchable while the upload is still in progress', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: null, body: '' })
    const payload = multipart('half-sent.bin', Buffer.alloc(3 * 1024 * 1024, 7))
    const body = new PassThrough()

    const uploading = uploadTo(app, id, body)
    body.write(payload.subarray(0, payload.length - 100))
    for (let i = 0; i < 50 || body.readableLength > 0; i++) await new Promise((r) => setImmediate(r))

    expect(await search(app, 'half')).toEqual([])

    body.end(payload.subarray(payload.length - 100))
    expect((await uploading).statusCode).toBe(201)
    expect(ids(await search(app, 'half'))).toEqual([id])
  })
})

describe('Attachment tokens', () => {
  it('never appear in a snippet, and are not searchable as words', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: null, body: '' })
    const attachment = await upload(app, id, 'photo.jpg')
    await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title: null, body: `the fuse box [[attachment:${attachment}]] behind the door` },
    })

    const [hit] = await search(app, 'fuse door')
    expect(marked(hit)).toBe('the [fuse] box behind the [door]')
    expect(await search(app, 'attachment')).toEqual([])
  })
})

describe('saving a Note', () => {
  it('updates its row: old words stop matching and new ones start', async () => {
    const { app } = await startApp()
    const id = await noteWith(app, { title: 'Plans', body: 'picnic on saturday' })

    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: 'Plans', body: 'cinema on sunday' } })

    expect(await search(app, 'picnic')).toEqual([])
    expect(ids(await search(app, 'cinema sun'))).toEqual([id])
  })
})

/** The results for a few queries, as a client would see them. */
async function resultsFor(app: App) {
  const out: Record<string, Hit[]> = {}
  for (const q of ['mil egg', 'cafe', 'manual', 'boil', 'door', 'x']) out[q] = await search(app, q)
  return out
}

async function householdOfNotes(app: App) {
  await noteWith(app, { title: 'Shopping', body: 'milk and eggs\nbread' })
  await noteWith(app, { title: 'Café', body: 'opens at nine' })
  const boiler = await noteWith(app, { title: 'Boiler', body: '' })
  const manual = await upload(app, boiler, 'boiler-manual.pdf')
  await upload(app, boiler, 'unreferenced-receipt.pdf')
  await app.inject({
    method: 'PUT',
    url: `/api/notes/${boiler}`,
    payload: { title: 'Boiler', body: `behind the door [[attachment:${manual}]] x` },
  })
}

describe('rebuilding the whole index', () => {
  it('gives the same results as the updates made along the way', async () => {
    const started = await startApp()
    await householdOfNotes(started.app)
    const incremental = await resultsFor(started.app)
    await started.close()

    const { db } = openUpgradedDatabase(started.dataDir, migrations, Fastify().log)
    try {
      db.exec('DELETE FROM note_search')
      rebuildSearchIndex(db)
    } finally {
      db.close()
    }
    const { app } = await startApp({ dataDir: started.dataDir })

    expect(await resultsFor(app)).toEqual(incremental)
    expect(incremental['manual']).toHaveLength(1)
  })
})

describe('upgrading a database from before search', () => {
  it('indexes the Notes and complete Attachments it already holds', async () => {
    const dataDir = tempDataDir()
    const before = migrations.findIndex((m) => m.name === '0003-search')
    const { db } = openUpgradedDatabase(dataDir, migrations.slice(0, before), Fastify().log)
    const insertNote = db.prepare(
      `INSERT INTO notes (title, body, created_at, updated_at) VALUES (?, ?, ?, ?) RETURNING id`,
    )
    const stamp = '2026-01-01T00:00:00.000Z'
    const noteId = insertNote.pluck().get('Old shopping', 'milk and eggs', stamp, stamp) as number
    const insertAttachment = db.prepare(
      `INSERT INTO attachments (note_id, kind, filename, mime_type, size, created_at, status)
       VALUES (?, 'file', ?, 'application/pdf', 0, ?, ?)`,
    )
    insertAttachment.run(noteId, 'old-manual.pdf', stamp, 'complete')
    insertAttachment.run(noteId, 'still-uploading.pdf', stamp, 'uploading')
    db.close()

    const { app } = await startApp({ dataDir })

    expect(ids(await search(app, 'mil egg'))).toEqual([noteId])
    expect(ids(await search(app, 'old manual'))).toEqual([noteId])
    expect(await search(app, 'still')).toEqual([])
  })
})
