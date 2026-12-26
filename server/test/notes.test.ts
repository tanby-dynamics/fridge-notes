import { extractLinks } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import { startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

/** The Latest edited note: a new empty one on a fresh data directory. */
async function getLatest(app: App) {
  const res = await app.inject({ method: 'GET', url: '/api/notes/latest' })
  expect(res.statusCode).toBe(200)
  return res.json()
}

async function saveNote(app: App, id: number, note: { title: string | null; body: string }) {
  return app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: note })
}

describe('the Current note', () => {
  it('is not kept by the server: each Device remembers its own', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)

    expect((await app.inject({ method: 'GET', url: '/api/current' })).statusCode).toBe(404)
    expect((await app.inject({ method: 'PUT', url: '/api/current', payload: { id } })).statusCode).toBe(404)
  })
})

describe('a new Note', () => {
  it('is empty and untitled, with its creation and edit times', async () => {
    const { app } = await startApp()

    const made = (await app.inject({ method: 'POST', url: '/api/notes' })).json()

    expect(made).toMatchObject({ id: expect.any(Number), title: null, body: '' })
    expect(Date.parse(made.createdAt)).not.toBeNaN()
    expect(Date.parse(made.updatedAt)).not.toBeNaN()
  })

  it('is still there after a restart', async () => {
    const first = await startApp()
    const made = (await first.app.inject({ method: 'POST', url: '/api/notes' })).json()
    await first.close()

    const { app } = await startApp({ dataDir: first.dataDir })

    expect((await app.inject({ method: 'GET', url: `/api/notes/${made.id}` })).json()).toMatchObject({ id: made.id })
  })
})

describe('saving a Note', () => {
  it('returns the same Title and body when it is read back', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)

    const saved = await saveNote(app, id, { title: 'Shopping', body: 'milk\neggs\n\nbread' })
    expect(saved.statusCode).toBe(200)

    const read = await app.inject({ method: 'GET', url: `/api/notes/${id}` })
    expect(read.statusCode).toBe(200)
    expect(read.json()).toMatchObject({ id, title: 'Shopping', body: 'milk\neggs\n\nbread' })
    expect((await getLatest(app)).title).toBe('Shopping')
  })

  it.each([
    ['an empty string', ''],
    ['whitespace', '   '],
    ['null', null],
  ])('returns the Title as null when it is saved as %s', async (_, title) => {
    const { app } = await startApp()
    const { id } = await getLatest(app)

    await saveNote(app, id, { title, body: 'just a body' })

    const read = await app.inject({ method: 'GET', url: `/api/notes/${id}` })
    expect(read.json()).toMatchObject({ title: null, body: 'just a body' })
  })

  it('lets the last write win', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)

    await saveNote(app, id, { title: 'First', body: 'one' })
    await saveNote(app, id, { title: 'Second', body: 'two' })

    const read = await app.inject({ method: 'GET', url: `/api/notes/${id}` })
    expect(read.json()).toMatchObject({ title: 'Second', body: 'two' })
  })

  it('moves the revision forward and keeps the creation time', async () => {
    const { app } = await startApp()
    const loaded = await getLatest(app)

    const saved = (await saveNote(app, loaded.id, { title: 'T', body: 'b' })).json()

    expect(saved.revision).toBeGreaterThan(loaded.revision)
    expect(saved.createdAt).toBe(loaded.createdAt)
  })

  it('returns a new revision on every save, one past the revision it replaced, and reading returns the latest', async () => {
    // The editor relies on "one past": a save that comes back more than one past
    // the revision it last saw means someone else saved in between.
    const { app } = await startApp()
    const loaded = await getLatest(app)

    const revisions: number[] = []
    for (const body of ['one', 'two', 'three']) {
      const saved = await saveNote(app, loaded.id, { title: null, body })
      revisions.push(saved.json().revision)
    }

    expect(revisions).toEqual([loaded.revision + 1, loaded.revision + 2, loaded.revision + 3])
    const read = await app.inject({ method: 'GET', url: `/api/notes/${loaded.id}` })
    expect(read.json()).toMatchObject({ revision: loaded.revision + 3, body: 'three' })
    expect((await getLatest(app)).revision).toBe(loaded.revision + 3)
  })

  it('is refused when the body is missing', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)

    const res = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: 'x' } })

    expect(res.statusCode).toBe(400)
  })
})

describe('a Note that does not exist', () => {
  it('is 404 to read and to save', async () => {
    const { app } = await startApp()

    expect((await app.inject({ method: 'GET', url: '/api/notes/999' })).statusCode).toBe(404)
    expect((await saveNote(app, 999, { title: null, body: '' })).statusCode).toBe(404)
  })
})

describe('a Note with Links', () => {
  it('stores its URLs unchanged, as plain text, and they are found again from that text', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)
    const body = 'Manual: https://example.com/boiler (page 4).\nwww.example.org/wifi, and https://example.com/boiler again'

    expect((await saveNote(app, id, { title: 'Boiler', body })).statusCode).toBe(200)

    const read = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(read.body).toBe(body)
    expect(extractLinks(read.body)).toEqual(['https://example.com/boiler', 'https://www.example.org/wifi'])
  })
})
