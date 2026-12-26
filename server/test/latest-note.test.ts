// The Latest edited note (#42), through GET /api/notes/latest: the Note saved or
// created most recently, which a Device shows when it remembers no Note of its own.
import { describe, expect, it } from 'vitest'
import { getLatestNote, startApp, tick } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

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

    expect(await getLatestNote(app)).toMatchObject({ id: early.id, title: 'Edited last' })
  })

  it('is the Note created most recently, when nothing was saved after it', async () => {
    const { app } = await startApp()
    const first = await create(app)
    await tick()
    await save(app, first.id, 'Saved first')
    await tick()

    const made = await create(app)

    expect(await getLatestNote(app)).toMatchObject({ id: made.id, title: null, body: '' })
  })

  it('comes with its Attachments and Links, like any Note', async () => {
    const { app } = await startApp()
    const { id } = await create(app)
    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: null, body: 'see https://example.com' } })

    expect(await getLatestNote(app)).toMatchObject({ id, attachments: [], links: ['https://example.com'] })
  })

  it('is a new empty Note when there are none, and the same one when asked again', async () => {
    // A fresh data directory has no Notes.
    const { app } = await startApp()
    expect((await app.inject({ method: 'GET', url: '/api/notes' })).json()).toEqual([])

    const latest = await getLatestNote(app)

    expect(latest).toMatchObject({ id: expect.any(Number), title: null, body: '' })
    expect((await getLatestNote(app)).id).toBe(latest.id)
    expect((await app.inject({ method: 'GET', url: '/api/notes' })).json()).toHaveLength(1)
  })
})
