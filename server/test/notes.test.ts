import { extractLinks } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import { getLatestNote, saveNote, startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

/** A save exactly as sent, with whatever base revision (or none) it carries. */
const put = (app: App, id: number, payload: Record<string, unknown>) =>
  app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload })

describe('the removed shared Current note endpoints', () => {
  it('is not kept by the server: each Device remembers its own', async () => {
    const { app } = await startApp()
    const { id } = await getLatestNote(app)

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
    const { id } = await getLatestNote(app)

    const saved = await saveNote(app, id, { title: 'Shopping', body: 'milk\neggs\n\nbread' })
    expect(saved.statusCode).toBe(200)

    const read = await app.inject({ method: 'GET', url: `/api/notes/${id}` })
    expect(read.statusCode).toBe(200)
    expect(read.json()).toMatchObject({ id, title: 'Shopping', body: 'milk\neggs\n\nbread' })
    expect((await getLatestNote(app)).title).toBe('Shopping')
  })

  it.each([
    ['an empty string', ''],
    ['whitespace', '   '],
    ['null', null],
  ])('returns the Title as null when it is saved as %s', async (_, title) => {
    const { app } = await startApp()
    const { id } = await getLatestNote(app)

    await saveNote(app, id, { title, body: 'just a body' })

    const read = await app.inject({ method: 'GET', url: `/api/notes/${id}` })
    expect(read.json()).toMatchObject({ title: null, body: 'just a body' })
  })

  it('refuses a save started from an out-of-date revision with 409 and the current Note, and changes nothing', async () => {
    // Two Devices load the same revision; the first one's save goes through.
    const { app } = await startApp()
    const loaded = await getLatestNote(app)
    const first = await put(app, loaded.id, { title: 'First', body: 'one', baseRevision: loaded.revision })
    expect(first.statusCode).toBe(200)

    const second = await put(app, loaded.id, { title: 'Second', body: 'two', baseRevision: loaded.revision })

    expect(second.statusCode).toBe(409)
    expect(second.json()).toMatchObject({
      id: loaded.id,
      title: 'First',
      body: 'one',
      revision: loaded.revision + 1,
      attachments: [],
      links: [],
    })
    const read = await app.inject({ method: 'GET', url: `/api/notes/${loaded.id}` })
    expect(read.json()).toMatchObject({ title: 'First', body: 'one', revision: loaded.revision + 1 })
  })

  it('takes a save started from the current revision, after an earlier one was refused', async () => {
    const { app } = await startApp()
    const loaded = await getLatestNote(app)
    await put(app, loaded.id, { title: null, body: 'milk', baseRevision: loaded.revision })
    const refused = await put(app, loaded.id, { title: null, body: 'eggs', baseRevision: loaded.revision })

    const merged = await put(app, loaded.id, { title: null, body: 'milk\neggs', baseRevision: refused.json().revision })

    expect(merged.statusCode).toBe(200)
    expect(merged.json()).toMatchObject({ body: 'milk\neggs', revision: loaded.revision + 2 })
  })

  it('answers a save it has been through already, named by its saveId, with the Note as it is now, and changes nothing', async () => {
    // A save sent as a tab closed went through; then someone else saved.
    const { app } = await startApp()
    const loaded = await getLatestNote(app)
    const save = { title: null, body: 'milk\neggs', baseRevision: loaded.revision, saveId: 'tab-1.3' }
    expect((await put(app, loaded.id, save)).statusCode).toBe(200)
    const after = (await saveNote(app, loaded.id, { title: null, body: 'milk' })).json()

    // Sent again, by whichever tab next finds the text that save was for.
    const again = await put(app, loaded.id, save)

    expect(again.statusCode).toBe(200)
    expect(again.json()).toMatchObject({ body: 'milk', revision: after.revision })
    expect((await app.inject({ method: 'GET', url: `/api/notes/${loaded.id}` })).json()).toMatchObject({
      body: 'milk',
      revision: after.revision,
    })
  })

  it('refuses a save named by a saveId it has not been through, when its revision is out of date', async () => {
    const { app } = await startApp()
    const loaded = await getLatestNote(app)
    await saveNote(app, loaded.id, { title: null, body: 'tea' })

    const res = await put(app, loaded.id, { title: null, body: 'eggs', baseRevision: loaded.revision, saveId: 'tab-1.4' })

    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ body: 'tea' })
  })

  it('keeps a saveId to its own Note', async () => {
    const { app } = await startApp()
    const first = await getLatestNote(app)
    const other = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
    await put(app, first.id, { title: null, body: 'one', baseRevision: first.revision, saveId: 'tab-1.5' })

    const res = await put(app, other.id, { title: null, body: 'two', baseRevision: other.revision, saveId: 'tab-1.5' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ body: 'two', revision: other.revision + 1 })
  })

  it('is refused with 400 when it does not say which revision it started from, as a tab on the old app would send it', async () => {
    const { app } = await startApp()
    const { id } = await getLatestNote(app)

    const res = await put(app, id, { title: 'Old tab', body: 'typed before the upgrade' })

    expect(res.statusCode).toBe(400)
    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()).toMatchObject({ title: null, body: '' })
  })

  it('moves the revision forward and keeps the creation time', async () => {
    const { app } = await startApp()
    const loaded = await getLatestNote(app)

    const saved = (await saveNote(app, loaded.id, { title: 'T', body: 'b' })).json()

    expect(saved.revision).toBeGreaterThan(loaded.revision)
    expect(saved.createdAt).toBe(loaded.createdAt)
  })

  it('returns a new revision on every save, one past the revision it replaced, and reading returns the latest', async () => {
    // The editor relies on "one past": a save that comes back more than one past
    // the revision it last saw means someone else saved in between.
    const { app } = await startApp()
    const loaded = await getLatestNote(app)

    const revisions: number[] = []
    for (const body of ['one', 'two', 'three']) {
      const saved = await saveNote(app, loaded.id, { title: null, body })
      revisions.push(saved.json().revision)
    }

    expect(revisions).toEqual([loaded.revision + 1, loaded.revision + 2, loaded.revision + 3])
    const read = await app.inject({ method: 'GET', url: `/api/notes/${loaded.id}` })
    expect(read.json()).toMatchObject({ revision: loaded.revision + 3, body: 'three' })
    expect((await getLatestNote(app)).revision).toBe(loaded.revision + 3)
  })

  it('is refused when the body is missing', async () => {
    const { app } = await startApp()
    const { id } = await getLatestNote(app)

    const res = await put(app, id, { title: 'x', baseRevision: 1 })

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
    const { id } = await getLatestNote(app)
    const body = 'Manual: https://example.com/boiler (page 4).\nwww.example.org/wifi, and https://example.com/boiler again'

    expect((await saveNote(app, id, { title: 'Boiler', body })).statusCode).toBe(200)

    const read = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(read.body).toBe(body)
    expect(extractLinks(read.body)).toEqual(['https://example.com/boiler', 'https://www.example.org/wifi'])
  })
})
