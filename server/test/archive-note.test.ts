// Archiving a Note through the HTTP API (#49): the Archived note leaves the
// notes list and search, the Latest edited note never picks it, and the
// archiving Device is handed the Note to show next. Archiving isn't an edit.
import { describe, expect, it } from 'vitest'
import { getLatestNote, multipart, startApp, tick } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

async function createNote(app: App, title: string, body = '') {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title, body } })
  return id as number
}

const archiveNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/archive` })
const listIds = async (app: App, q?: string) =>
  (await app.inject({ method: 'GET', url: q ? `/api/notes?q=${encodeURIComponent(q)}` : '/api/notes' }))
    .json()
    .map((n: { id: number }) => n.id)

describe('archiving a Note', () => {
  it('leaves it out of the notes list and out of search results', async () => {
    const { app } = await startApp()
    const kept = await createNote(app, 'Kept', 'boiler is fine')
    const archived = await createNote(app, 'Boiler', 'settings for the boiler')

    expect((await archiveNote(app, archived)).statusCode).toBe(200)

    expect(await listIds(app)).toEqual([kept])
    expect(await listIds(app, 'boiler')).toEqual([kept])
  })

  it('keeps its text and its Attachments, and the Note says it is archived', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Boiler', 'settings for the boiler')
    const upload = await app.inject({
      method: 'POST',
      url: `/api/notes/${id}/attachments?kind=file`,
      ...multipart({ filename: 'manual.pdf', bytes: Buffer.alloc(10, 7) }),
    })
    expect(upload.statusCode).toBe(201)
    const before = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(before.archived).toBe(false)

    await archiveNote(app, id)

    const after = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(after).toMatchObject({
      title: 'Boiler',
      body: 'settings for the boiler',
      archived: true,
      // Not an edit: the same revision and save time.
      revision: before.revision,
      updatedAt: before.updatedAt,
      attachments: [expect.objectContaining({ id: upload.json().id, filename: 'manual.pdf' })],
    })
  })

  it('does not make it the Latest edited note, nor move the others in the list', async () => {
    const { app } = await startApp()
    const first = await createNote(app, 'First')
    await tick()
    const second = await createNote(app, 'Second')
    await tick()
    const third = await createNote(app, 'Third')
    await tick()
    await app.inject({ method: 'PUT', url: `/api/notes/${first}`, payload: { title: 'Edited last', body: '' } })
    await tick()

    await archiveNote(app, second)

    expect((await getLatestNote(app)).id).toBe(first)
    expect(await listIds(app)).toEqual([third, first])
  })

  it('returns 404 for a Note that does not exist, and changes nothing', async () => {
    const { app } = await startApp()
    const kept = await createNote(app, 'Kept')

    expect((await archiveNote(app, 999)).statusCode).toBe(404)

    expect(await listIds(app)).toEqual([kept])
  })
})

describe('the Latest edited note, with Archived notes', () => {
  it('is never an Archived note, even the one saved most recently', async () => {
    const { app } = await startApp()
    const older = await createNote(app, 'Older')
    await tick()
    const newer = await createNote(app, 'Newer')

    await archiveNote(app, newer)

    expect(await getLatestNote(app)).toMatchObject({ id: older, archived: false })
  })

  it('is a new empty Note when every Note is archived', async () => {
    const { app } = await startApp()
    const only = await createNote(app, 'Only one', 'some text')
    await archiveNote(app, only)

    const latest = await getLatestNote(app)

    expect(latest).toMatchObject({ title: null, body: '', archived: false })
    expect(latest.id).not.toBe(only)
    expect(await listIds(app)).toEqual([latest.id])
  })
})

describe('what an archive returns: the Note the archiving Device shows next', () => {
  it('is the Latest edited note among those not archived', async () => {
    const { app } = await startApp()
    const early = await createNote(app, 'Created early')
    await tick()
    await createNote(app, 'Created last')
    await tick()
    const archived = await createNote(app, 'Archived')
    await tick()
    await app.inject({ method: 'PUT', url: `/api/notes/${early}`, payload: { title: 'Edited last', body: 'kept' } })

    const res = await archiveNote(app, archived)

    expect(res.json()).toMatchObject({ id: early, title: 'Edited last', archived: false, attachments: [] })
  })

  it('is one new empty Note when the last unarchived Note is archived', async () => {
    const { app } = await startApp()
    const only = await createNote(app, 'Only one')

    const res = await archiveNote(app, only)

    const fresh = res.json()
    expect(fresh).toMatchObject({ title: null, body: '', archived: false })
    expect(fresh.id).not.toBe(only)
    expect(await listIds(app)).toEqual([fresh.id])
  })
})
