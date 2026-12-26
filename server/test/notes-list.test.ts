import { describe, expect, it } from 'vitest'
import { startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

/** Creation times are stored to the millisecond; waiting keeps them distinct. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

async function createNote(app: App) {
  const res = await app.inject({ method: 'POST', url: '/api/notes' })
  expect(res.statusCode).toBe(201)
  return res.json()
}

async function saveNote(app: App, id: number, note: { title: string | null; body: string }) {
  const res = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: note })
  expect(res.statusCode).toBe(200)
  return res.json()
}

async function listNotes(app: App) {
  const res = await app.inject({ method: 'GET', url: '/api/notes' })
  expect(res.statusCode).toBe(200)
  return res.json()
}

/** The Latest edited note: a new empty one on a fresh data directory. */
async function getLatest(app: App) {
  const res = await app.inject({ method: 'GET', url: '/api/notes/latest' })
  expect(res.statusCode).toBe(200)
  return res.json()
}

describe('the notes list', () => {
  it('holds the one empty Note a fresh data directory starts with', async () => {
    const { app } = await startApp()
    const first = await getLatest(app)

    const list = await listNotes(app)

    expect(list).toEqual([{ id: first.id, title: null, preview: '', createdAt: first.createdAt }])
  })

  it('is newest created first', async () => {
    const { app } = await startApp()
    const first = await getLatest(app)
    await tick()
    const second = await createNote(app)
    await tick()
    const third = await createNote(app)

    const ids = (await listNotes(app)).map((n: { id: number }) => n.id)

    expect(ids).toEqual([third.id, second.id, first.id])
  })

  it('does not move a Note when it is edited', async () => {
    const { app } = await startApp()
    const old = await getLatest(app)
    await tick()
    const recent = await createNote(app)
    await tick()

    await saveNote(app, old.id, { title: 'Edited later', body: 'still old' })

    const ids = (await listNotes(app)).map((n: { id: number }) => n.id)
    expect(ids).toEqual([recent.id, old.id])
  })

  it('shows each Note’s Title and a one-line preview of its body', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)
    await saveNote(app, id, { title: 'Shopping', body: '\n  milk  \n\neggs\nbread' })

    const [row] = await listNotes(app)

    expect(row).toMatchObject({ id, title: 'Shopping', preview: 'milk eggs bread' })
  })

  it('caps a long preview', async () => {
    const { app } = await startApp()
    const { id } = await getLatest(app)
    await saveNote(app, id, { title: null, body: 'word '.repeat(1000) })

    const [row] = await listNotes(app)

    expect(row.title).toBeNull()
    expect(row.preview.startsWith('word word')).toBe(true)
    expect(row.preview.length).toBeLessThanOrEqual(200)
  })
})

describe('creating a Note', () => {
  it('adds an empty untitled Note at the top of the list', async () => {
    const { app } = await startApp()
    const before = await getLatest(app)
    await tick()

    const created = await createNote(app)

    expect(created).toMatchObject({ title: null, body: '' })
    expect(created.id).not.toBe(before.id)
    expect((await listNotes(app)).map((n: { id: number }) => n.id)).toEqual([created.id, before.id])
  })
})