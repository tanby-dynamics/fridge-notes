// Versions (#69, ADR 0006): a save that arrives after the Note has gone
// 10 minutes without one keeps the Title and text from before it, and
// GET /api/notes/:id/versions lists them, newest first. Saves that never pause
// that long still keep one every 30 minutes (#72), and a Revert always keeps
// what it replaces (#71). The server's clock is moved on by hand through the
// test clock (TEST_CLOCK).
import { describe, expect, it } from 'vitest'
import {
  advanceClock,
  archiveNote,
  bodiesOfVersions,
  createNote,
  getLatestNote,
  listIds,
  MINUTE,
  saveNote,
  startApp,
  startWithClock,
  versionOf,
  versionsOf,
} from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

describe('a save after the Note has gone 10 minutes without one', () => {
  it('keeps the Title and text from before it as a Version, with when it was kept', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk\neggs')
    const { now } = await advanceClock(app, 10 * MINUTE)

    await saveNote(app, id, { title: 'Shopping', body: 'milk\neggs\nbread' })

    const versions = await versionsOf(app, id)
    expect(versions).toEqual([{ id: expect.any(Number), keptAt: expect.any(String) }])
    const { id: versionId, keptAt } = versions[0]!
    // Kept as the save arrived, on the moved-on clock.
    expect(Date.parse(keptAt) - Date.parse(now)).toBeGreaterThanOrEqual(0)
    expect(Date.parse(keptAt) - Date.parse(now)).toBeLessThan(MINUTE)
    const kept = await versionOf(app, id, versionId)
    expect(kept.statusCode).toBe(200)
    expect(kept.json()).toEqual({ id: versionId, keptAt, title: 'Shopping', body: 'milk\neggs' })
  })

  it('keeps an untitled Note with no Title', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, '', 'milk')
    await advanceClock(app, 11 * MINUTE)

    await saveNote(app, id, { title: 'Shopping', body: 'milk' })

    const [version] = await versionsOf(app, id)
    expect((await versionOf(app, id, version!.id)).json()).toMatchObject({ title: null, body: 'milk' })
  })

  it('lists the Versions newest first', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'eggs' })
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'bread' })

    expect(await bodiesOfVersions(app, id)).toEqual(['eggs', 'milk'])
  })
})

describe('saves that keep arriving less than 10 minutes apart', () => {
  /** Saves "milk", then "milk 1", "milk 2" and so on, each `every` after the last. */
  async function keepEditing(app: App, id: number, saves: number, every = 9 * MINUTE) {
    for (let i = 1; i <= saves; i++) {
      await advanceClock(app, every)
      expect((await saveNote(app, id, { title: 'Shopping', body: `milk ${i}` })).statusCode).toBe(200)
    }
  }

  it('keep a Version once 30 minutes have passed since the last one', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'milk 0' })
    expect(await versionsOf(app, id)).toHaveLength(1)

    // 9, 18 and 27 minutes after the last Version: none.
    await keepEditing(app, id, 3)
    expect(await versionsOf(app, id)).toHaveLength(1)
    // 36 minutes after it: what that save replaced.
    await keepEditing(app, id, 1)

    const [newest] = await versionsOf(app, id)
    expect((await versionOf(app, id, newest!.id)).json()).toMatchObject({ title: 'Shopping', body: 'milk 3' })
    expect(await versionsOf(app, id)).toHaveLength(2)
  })

  it('keep the first Version once 30 minutes have passed since the Note was created', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')

    await keepEditing(app, id, 3)
    expect(await versionsOf(app, id)).toEqual([])
    await keepEditing(app, id, 1)

    const [version] = await versionsOf(app, id)
    expect((await versionOf(app, id, version!.id)).json()).toMatchObject({ body: 'milk 3' })
  })

  it('keep no Version identical to the one before it', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'eggs' })
    // Back to "milk", which is what the Version holds, for the next 36 minutes.
    await saveNote(app, id, { title: 'Shopping', body: 'milk' })
    for (let i = 0; i < 4; i++) {
      await advanceClock(app, 9 * MINUTE)
      await saveNote(app, id, { title: 'Shopping', body: 'milk' })
    }

    expect(await versionsOf(app, id)).toHaveLength(1)
  })
})

describe('a save to a Note that was empty', () => {
  it('keeps no Version: there was nothing to get back', async () => {
    const { app } = await startWithClock()
    const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
    await advanceClock(app, 10 * MINUTE)

    await saveNote(app, id, { title: 'Shopping', body: 'milk' })

    expect(await versionsOf(app, id)).toEqual([])
  })
})

describe('a Version that was due but not kept', () => {
  it('starts the 30 minutes again: a Note emptied, then typed into after an idle gap, keeps no half-typed Version', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: '', body: '' })
    expect(await bodiesOfVersions(app, id)).toEqual(['milk'])
    // Left empty well past 30 minutes, then typed into: the empty Note isn't kept.
    await advanceClock(app, 40 * MINUTE)
    await saveNote(app, id, { title: '', body: 'b' })

    await advanceClock(app, MINUTE)
    await saveNote(app, id, { title: '', body: 'br' })

    expect(await bodiesOfVersions(app, id)).toEqual(['milk'])
  })

  it('starts the 30 minutes again when it was identical to the one before it', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'eggs' })
    // Straight back to what was kept, then left alone well past 30 minutes.
    await saveNote(app, id, { title: 'Shopping', body: 'milk' })
    await advanceClock(app, 40 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'milk b' })

    await advanceClock(app, MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'milk br' })

    expect(await bodiesOfVersions(app, id)).toEqual(['milk'])
  })
})

describe('a save sooner than 10 minutes after the last one', () => {
  it('keeps no Version', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 9 * MINUTE)

    await saveNote(app, id, { title: 'Shopping', body: 'milk\neggs' })

    expect(await versionsOf(app, id)).toEqual([])
  })
})

describe('a Version identical to the Version kept just before it', () => {
  it('is not kept', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'milk\neggs' })
    // Straight back to what was kept, then left alone again.
    await saveNote(app, id, { title: 'Shopping', body: 'milk' })
    await advanceClock(app, 10 * MINUTE)

    await saveNote(app, id, { title: 'Shopping', body: 'bread' })

    expect(await versionsOf(app, id)).toHaveLength(1)
  })
})

describe('a save that changes nothing', () => {
  it('keeps no Version when it is stale', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    const { revision } = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    await saveNote(app, id, { title: 'Shopping', body: 'milk\neggs' })
    await advanceClock(app, 10 * MINUTE)

    const stale = await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title: 'Shopping', body: 'bread', baseRevision: revision },
    })

    expect(stale.statusCode).toBe(409)
    expect(await versionsOf(app, id)).toEqual([])
  })

  it('keeps no Version when it is sent again with the saveId of one that went through', async () => {
    const { app } = await startWithClock()
    const id = await createNote(app, 'Shopping', 'milk')
    const { revision } = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    const payload = { title: 'Shopping', body: 'milk\neggs', baseRevision: revision, saveId: 'save-1' }
    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload })
    await advanceClock(app, 10 * MINUTE)

    const again = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload })

    expect(again.statusCode).toBe(200)
    expect(await versionsOf(app, id)).toEqual([])
  })
})

describe("a Note's Versions", () => {
  /** A Note with one Version, holding "milk". */
  async function noteWithVersion(app: App) {
    const id = await createNote(app, 'Shopping', 'milk')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'eggs' })
    const versions = await versionsOf(app, id)
    expect(versions).toHaveLength(1)
    return { id, versions }
  }

  it('go when the Note is deleted', async () => {
    const { app } = await startWithClock()
    const { id, versions } = await noteWithVersion(app)

    expect((await app.inject({ method: 'DELETE', url: `/api/notes/${id}` })).statusCode).toBe(200)

    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}/versions` })).statusCode).toBe(404)
    expect((await versionOf(app, id, versions[0]!.id)).statusCode).toBe(404)
  })

  it('are left alone by Archive and Unarchive', async () => {
    const { app } = await startWithClock()
    const { id, versions } = await noteWithVersion(app)

    await archiveNote(app, id)
    expect(await versionsOf(app, id)).toEqual(versions)
    await app.inject({ method: 'POST', url: `/api/notes/${id}/unarchive` })
    expect(await versionsOf(app, id)).toEqual(versions)
  })

  it('are not searched', async () => {
    const { app } = await startWithClock()
    const { id } = await noteWithVersion(app)

    expect(await listIds(app, 'eggs')).toEqual([id])
    expect(await listIds(app, 'milk')).toEqual([])
  })

  it('are left out of Backups: the Note a Restore adds from one has none', async () => {
    const { app } = await startWithClock()
    await noteWithVersion(app)
    const zip = (await app.inject({ method: 'GET', url: '/api/backup' })).rawPayload
    const other = await startApp()

    const restored = await other.app.inject({
      method: 'POST',
      url: '/api/restore?mode=keep-both',
      headers: { 'content-type': 'application/zip' },
      payload: zip,
    })

    expect(restored.json()).toMatchObject({ added: 1 })
    const [added] = await listIds(other.app, 'eggs')
    expect(await versionsOf(other.app, added!)).toEqual([])
  })

  it("of another Note aren't found under this one", async () => {
    const { app } = await startWithClock()
    const { versions } = await noteWithVersion(app)
    const other = await createNote(app, 'Other')

    expect((await versionOf(app, other, versions[0]!.id)).statusCode).toBe(404)
  })

  it("aren't there for a Note that isn't", async () => {
    const { app } = await startWithClock()

    expect((await app.inject({ method: 'GET', url: '/api/notes/999/versions' })).statusCode).toBe(404)
  })
})

describe('a Revert', () => {
  /** A Note holding "milk", with a Version holding "eggs" kept 10 minutes ago. */
  async function noteToRevert(app: App) {
    const id = await createNote(app, 'Shopping', 'eggs')
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body: 'milk' })
    const [version] = await versionsOf(app, id)
    return { id, version: (await versionOf(app, id, version!.id)).json() }
  }

  /** Saves a Version's Title and text as a Revert, from the Note's current revision. */
  async function revert(app: App, id: number, { title, body }: { title: string | null; body: string }) {
    const { revision } = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    const res = await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title, body, baseRevision: revision, revert: true },
    })
    expect(res.statusCode).toBe(200)
    return res.json()
  }

  it('keeps the Title and text it replaces as a Version, even moments after the last save', async () => {
    const { app } = await startWithClock()
    const { id, version } = await noteToRevert(app)
    await advanceClock(app, MINUTE)

    expect(await revert(app, id, version)).toMatchObject({ title: 'Shopping', body: 'eggs' })

    const [newest] = await versionsOf(app, id)
    expect((await versionOf(app, id, newest!.id)).json()).toMatchObject({ title: 'Shopping', body: 'milk' })
    expect(await versionsOf(app, id)).toHaveLength(2)
  })

  it('counts as an edit: the Note’s updated time and revision move on, and it becomes the Latest edited note', async () => {
    const { app } = await startWithClock()
    const { id, version } = await noteToRevert(app)
    const before = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    await createNote(app, 'Edited since')
    await advanceClock(app, MINUTE)

    const reverted = await revert(app, id, version)

    expect(reverted.revision).toBe(before.revision + 1)
    expect(Date.parse(reverted.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt))
    expect(await getLatestNote(app)).toMatchObject({ id, body: 'eggs' })
  })

  it('never changes whether the Note is Archived', async () => {
    const { app } = await startWithClock()
    const { id, version } = await noteToRevert(app)
    await archiveNote(app, id)

    expect(await revert(app, id, version)).toMatchObject({ body: 'eggs', archived: true })
    await app.inject({ method: 'POST', url: `/api/notes/${id}/unarchive` })
    expect(await revert(app, id, { title: 'Shopping', body: 'milk' })).toMatchObject({ body: 'milk', archived: false })
  })
})

describe('the test clock', () => {
  it('is not served unless TEST_CLOCK is set', async () => {
    const { app } = await startApp()

    const res = await app.inject({ method: 'POST', url: '/api/test/clock', payload: { advanceMs: MINUTE } })

    expect(res.statusCode).toBe(404)
  })

  it('is warned about at startup when TEST_CLOCK is set', async () => {
    const { logs } = await startApp({ env: { TEST_CLOCK: '1', LOG_LEVEL: 'warn' } })

    expect(logs).toContainEqual(expect.objectContaining({ level: 40, msg: expect.stringMatching(/^TEST_CLOCK is on/) }))
  })

  it('is not warned about without TEST_CLOCK', async () => {
    const { logs } = await startApp({ env: { LOG_LEVEL: 'warn' } })

    expect(logs.filter((l) => /TEST_CLOCK/.test(l.msg))).toEqual([])
  })
})
