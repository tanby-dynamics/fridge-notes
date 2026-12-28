// Unarchiving a Note through the HTTP API (#51): it returns to the notes list
// and search in its creation-date place, it isn't an edit, and the Device that
// unarchived it is handed the Note back so it can stay on it.
import { describe, expect, it } from 'vitest'
import { getLatestNote, startApp, tick } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

async function createNote(app: App, title: string, body = '') {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title, body } })
  return id as number
}

const archiveNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/archive` })
const unarchiveNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/unarchive` })
const getNote = async (app: App, id: number) => (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
const listIds = async (app: App, q?: string) =>
  (await app.inject({ method: 'GET', url: q ? `/api/notes?q=${encodeURIComponent(q)}` : '/api/notes' }))
    .json()
    .map((n: { id: number }) => n.id)

describe('unarchiving a Note', () => {
  it('returns it to the notes list in its creation-date place, and to search', async () => {
    const { app } = await startApp()
    const first = await createNote(app, 'First', 'boiler is fine')
    await tick()
    const middle = await createNote(app, 'Boiler', 'settings for the boiler')
    await tick()
    const last = await createNote(app, 'Last')
    await archiveNote(app, middle)

    expect((await unarchiveNote(app, middle)).statusCode).toBe(200)

    expect(await listIds(app)).toEqual([last, middle, first])
    expect(await listIds(app, 'boiler')).toEqual([middle, first])
  })

  it('returns the Note, no longer archived, with its text, revision and save time unchanged', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Boiler', 'settings for the boiler')
    const before = await getNote(app, id)
    await archiveNote(app, id)

    const res = await unarchiveNote(app, id)

    const expected = {
      id,
      title: 'Boiler',
      body: 'settings for the boiler',
      archived: false,
      revision: before.revision,
      updatedAt: before.updatedAt,
      attachments: [],
    }
    expect(res.json()).toMatchObject(expected)
    expect(await getNote(app, id)).toMatchObject(expected)
  })

  it('does not make it the Latest edited note', async () => {
    const { app } = await startApp()
    const archived = await createNote(app, 'Saved first')
    await tick()
    const edited = await createNote(app, 'Saved last')
    await archiveNote(app, archived)
    await tick()

    await unarchiveNote(app, archived)

    expect((await getLatestNote(app)).id).toBe(edited)
  })

  it('leaves a Note that is not archived as it is', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Never archived')
    const before = await getNote(app, id)

    const res = await unarchiveNote(app, id)

    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ id, archived: false, revision: before.revision, updatedAt: before.updatedAt })
  })

  it('returns 404 for a Note that does not exist', async () => {
    const { app } = await startApp()

    expect((await unarchiveNote(app, 999)).statusCode).toBe(404)
  })
})
