// Showing Archived notes (#50): with archived=include, the notes list and
// search take in Archived notes too, marked as archived, in the usual order.
// Without it they're left out, and the Latest edited note never picks one.
import { describe, expect, it } from 'vitest'
import { getLatestNote, startApp, tick } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

async function createNote(app: App, title: string, body = '') {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title, body } })
  return id as number
}

const archiveNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/archive` })
const rows = async (app: App, query: Record<string, string>) =>
  (await app.inject({ method: 'GET', url: `/api/notes?${new URLSearchParams(query)}` }))
    .json()
    .map((n: { id: number; archived: boolean }) => ({ id: n.id, archived: n.archived }))

describe('the notes list with archived=include', () => {
  it('has every Note, Archived notes included and marked, newest created first', async () => {
    const { app } = await startApp()
    const first = await createNote(app, 'First')
    await tick()
    const second = await createNote(app, 'Second')
    await tick()
    const third = await createNote(app, 'Third')
    await archiveNote(app, second)

    expect(await rows(app, { archived: 'include' })).toEqual([
      { id: third, archived: false },
      { id: second, archived: true },
      { id: first, archived: false },
    ])
    expect(await rows(app, {})).toEqual([
      { id: third, archived: false },
      { id: first, archived: false },
    ])
  })
})

describe('search with archived=include', () => {
  it('takes in matching Archived notes, marked; without it they are left out', async () => {
    const { app } = await startApp()
    const kept = await createNote(app, 'Kept', 'boiler is fine')
    await tick()
    const archived = await createNote(app, 'Boiler', 'settings for the boiler')
    await tick()
    await createNote(app, 'Unrelated', 'nothing here')
    await archiveNote(app, archived)

    expect(await rows(app, { q: 'boiler', archived: 'include' })).toEqual([
      { id: archived, archived: true },
      { id: kept, archived: false },
    ])
    expect(await rows(app, { q: 'boiler' })).toEqual([{ id: kept, archived: false }])
  })
})

describe('the Latest edited note, while Archived notes are shown', () => {
  it('is still never an Archived note', async () => {
    const { app } = await startApp()
    const older = await createNote(app, 'Older')
    await tick()
    const newer = await createNote(app, 'Newer')
    await archiveNote(app, newer)

    await rows(app, { archived: 'include' })

    expect((await getLatestNote(app)).id).toBe(older)
  })
})

it('refuses an archived value other than include', async () => {
  const { app } = await startApp()

  expect((await app.inject({ method: 'GET', url: '/api/notes?archived=only' })).statusCode).toBe(400)
})
