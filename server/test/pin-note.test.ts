// Pinning and Unpinning a Note through the HTTP API (#76): Pinned notes come
// first in the notes list and search, newest created first among themselves,
// then every other Note by creation date. Pinning isn't an edit.
import { describe, expect, it } from 'vitest'
import {
  advanceClock,
  archiveNote,
  bodiesOfVersions,
  createNote,
  getLatestNote,
  listIds,
  MINUTE,
  pinNote,
  saveNote,
  startApp,
  startWithClock,
  tick,
  unpinNote,
  versionsOf,
} from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const getNote = async (app: App, id: number) => (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()

/** The notes list's (or search's) rows, as whether each is pinned and archived. */
const rows = async (app: App, query: Record<string, string>) =>
  (await app.inject({ method: 'GET', url: `/api/notes?${new URLSearchParams(query)}` }))
    .json()
    .map((n: { id: number; pinned: boolean; archived: boolean }) => ({ id: n.id, pinned: n.pinned, archived: n.archived }))

describe('the notes list with Pinned notes', () => {
  it('has the Pinned notes first, newest created first, then the rest by creation date', async () => {
    const { app } = await startApp()
    const first = await createNote(app, 'Wi-Fi')
    await tick()
    const second = await createNote(app, 'Shopping')
    await tick()
    const third = await createNote(app, 'Bin days')
    await tick()
    const fourth = await createNote(app, 'Holiday')

    expect((await pinNote(app, first)).statusCode).toBe(200)
    expect((await pinNote(app, third)).statusCode).toBe(200)

    expect(await listIds(app)).toEqual([third, first, fourth, second])
  })

  it('keeps a Pinned note on top when a newer Note is created', async () => {
    const { app } = await startApp()
    const pinned = await createNote(app, 'Wi-Fi')
    await pinNote(app, pinned)
    await tick()

    const newer = await createNote(app, 'Shopping')

    expect(await listIds(app)).toEqual([pinned, newer])
  })

  it('puts an Unpinned note back in its creation-date place', async () => {
    const { app } = await startApp()
    const first = await createNote(app, 'Wi-Fi')
    await tick()
    const second = await createNote(app, 'Shopping')
    await pinNote(app, first)

    const res = await unpinNote(app, first)

    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ id: first, pinned: false })
    expect(await listIds(app)).toEqual([second, first])
  })

  it('marks each row as pinned or not', async () => {
    const { app } = await startApp()
    const pinned = await createNote(app, 'Wi-Fi')
    await tick()
    const other = await createNote(app, 'Shopping')
    await pinNote(app, pinned)

    expect(await rows(app, {})).toEqual([
      { id: pinned, pinned: true, archived: false },
      { id: other, pinned: false, archived: false },
    ])
  })
})

describe('search with Pinned notes', () => {
  it('has the matching Pinned notes first, and leaves out those that do not match', async () => {
    const { app } = await startApp()
    const pinnedMatch = await createNote(app, 'Boiler', 'settings for the boiler')
    await tick()
    const pinnedOther = await createNote(app, 'Wi-Fi', 'password')
    await tick()
    const match = await createNote(app, 'Service', 'boiler service due')
    await pinNote(app, pinnedMatch)
    await pinNote(app, pinnedOther)

    expect(await listIds(app, 'boiler')).toEqual([pinnedMatch, match])
  })
})

describe('the notes list with archived=include and Pinned notes', () => {
  it('has the Pinned notes first, with the Archived notes among the rest by creation date', async () => {
    const { app } = await startApp()
    const first = await createNote(app, 'First')
    await tick()
    const archived = await createNote(app, 'Archived')
    await tick()
    const third = await createNote(app, 'Third')
    await tick()
    const pinned = await createNote(app, 'Pinned')
    await archiveNote(app, archived)
    await pinNote(app, first)
    await pinNote(app, pinned)

    expect(await rows(app, { archived: 'include' })).toEqual([
      { id: pinned, pinned: true, archived: false },
      { id: first, pinned: true, archived: false },
      { id: third, pinned: false, archived: false },
      { id: archived, pinned: false, archived: true },
    ])
  })
})

describe('pinning and unpinning a Note', () => {
  it('returns the Note, pinned, with its text, revision and save time unchanged', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Wi-Fi', 'password')
    const before = await getNote(app, id)

    const pinned = await pinNote(app, id)

    expect(pinned.statusCode).toBe(200)
    expect(pinned.json()).toMatchObject({ ...before, pinned: true })
    expect(await getNote(app, id)).toEqual({ ...before, pinned: true })
    expect((await unpinNote(app, id)).json()).toMatchObject({ ...before, pinned: false })
  })

  it('does not make it the Latest edited note', async () => {
    const { app } = await startApp()
    const older = await createNote(app, 'Wi-Fi')
    await tick()
    const newer = await createNote(app, 'Shopping')
    await tick()

    await pinNote(app, older)
    expect((await getLatestNote(app)).id).toBe(newer)
    await unpinNote(app, older)
    expect((await getLatestNote(app)).id).toBe(newer)
  })

  it('cannot cause a Clash: a save started before it still goes through', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Wi-Fi', 'password')
    const { revision } = await getNote(app, id)

    await pinNote(app, id)
    const saved = await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title: 'Wi-Fi', body: 'new password', baseRevision: revision },
    })

    expect(saved.statusCode).toBe(200)
    expect(saved.json()).toMatchObject({ body: 'new password', pinned: true })
  })

  it('keeps no Version, and does not start a new editing session', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Wi-Fi', 'password')
    await advanceClock(app, 10 * MINUTE)

    await pinNote(app, id)
    await unpinNote(app, id)
    expect(await versionsOf(app, id)).toEqual([])

    // The save after them is still the first after a 10-minute gap.
    await saveNote(app, id, { title: 'Wi-Fi', body: 'new password' })
    expect(await bodiesOfVersions(app, id)).toEqual(['password'])
  })

  it('lets any number of Notes be pinned', async () => {
    const { app } = await startApp()
    const a = await createNote(app, 'A')
    await tick()
    const b = await createNote(app, 'B')
    await tick()
    const c = await createNote(app, 'C')
    await tick()
    const unpinned = await createNote(app, 'D')
    for (const id of [a, b, c]) await pinNote(app, id)

    expect(await rows(app, {})).toEqual([
      { id: c, pinned: true, archived: false },
      { id: b, pinned: true, archived: false },
      { id: a, pinned: true, archived: false },
      { id: unpinned, pinned: false, archived: false },
    ])
  })

  it('returns 404 for a Note that does not exist', async () => {
    const { app } = await startApp()

    expect((await pinNote(app, 999)).statusCode).toBe(404)
    expect((await unpinNote(app, 999)).statusCode).toBe(404)
  })
})

describe('archiving a Pinned note', () => {
  it('unpins it, and still is not an edit', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Wi-Fi', 'password')
    await pinNote(app, id)
    const before = await getNote(app, id)

    await archiveNote(app, id)

    expect(await getNote(app, id)).toEqual({ ...before, archived: true, pinned: false })
  })

  it('brings it back unpinned, in its creation-date place, when it is unarchived', async () => {
    const { app } = await startApp()
    const wifi = await createNote(app, 'Wi-Fi')
    await tick()
    const newer = await createNote(app, 'Shopping')
    await pinNote(app, wifi)
    await archiveNote(app, wifi)

    const res = await app.inject({ method: 'POST', url: `/api/notes/${wifi}/unarchive` })

    expect(res.json()).toMatchObject({ id: wifi, archived: false, pinned: false })
    expect(await rows(app, {})).toEqual([
      { id: newer, pinned: false, archived: false },
      { id: wifi, pinned: false, archived: false },
    ])
  })

  it('refuses to pin an Archived note, and leaves it unchanged', async () => {
    const { app } = await startApp()
    const id = await createNote(app, 'Wi-Fi')
    await tick()
    await createNote(app, 'Shopping')
    await archiveNote(app, id)
    const before = await getNote(app, id)

    const res = await pinNote(app, id)

    expect(res.statusCode).toBe(409)
    expect(await getNote(app, id)).toEqual(before)
  })
})
