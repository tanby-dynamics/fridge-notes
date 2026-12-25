import { describe, expect, it } from 'vitest'
import { startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

// updated_at has millisecond resolution; a tick keeps one edit clearly after another.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

async function getLatest(app: App) {
  const res = await app.inject({ method: 'GET', url: '/api/notes/latest' })
  expect(res.statusCode).toBe(200)
  return res.json()
}

async function create(app: App) {
  const res = await app.inject({ method: 'POST', url: '/api/notes' })
  expect(res.statusCode).toBe(201)
  return res.json()
}

async function save(app: App, id: number, title: string) {
  const res = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title, body: '' } })
  expect(res.statusCode).toBe(200)
}

describe('the Latest edited note', () => {
  it('is the Note saved most recently, even when another was created after it', async () => {
    const { app } = await startApp()
    const early = await create(app)
    await tick()
    await create(app)
    await tick()

    await save(app, early.id, 'Edited last')

    expect(await getLatest(app)).toMatchObject({ id: early.id, title: 'Edited last' })
  })

  it('is the Note created most recently, when nothing was saved after it', async () => {
    const { app } = await startApp()
    const first = await create(app)
    await tick()
    await save(app, first.id, 'Saved first')
    await tick()

    const made = await create(app)

    expect(await getLatest(app)).toMatchObject({ id: made.id, title: null, body: '' })
  })

  it('comes with its Attachments and Links, like any Note', async () => {
    const { app } = await startApp()
    const { id } = await create(app)
    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: null, body: 'see https://example.com' } })

    expect(await getLatest(app)).toMatchObject({ id, attachments: [], links: ['https://example.com'] })
  })

  it('is a new empty Note when there are none, and the same one when asked again', async () => {
    // A fresh data directory has no Notes.
    const { app } = await startApp()
    expect((await app.inject({ method: 'GET', url: '/api/notes' })).json()).toEqual([])

    const latest = await getLatest(app)

    expect(latest).toMatchObject({ id: expect.any(Number), title: null, body: '' })
    expect((await getLatest(app)).id).toBe(latest.id)
    expect((await app.inject({ method: 'GET', url: '/api/notes' })).json()).toHaveLength(1)
  })
})
