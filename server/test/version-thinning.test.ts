// Thinning older Versions (#73, ADR 0006). Through the API: whenever a Version
// of a Note is kept, that Note's older Versions are thinned. Through the
// notes store, with a clock moved by hand: a sweep at startup and every
// THIN_EVERY_MS after thins every Note's, Archived notes' included. No Note's
// current Title and text change. The rule itself is tried with fixed times in
// thinning.test.ts. In the API tests the server's clock is moved on through
// the test clock (TEST_CLOCK).
import Fastify from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { migrations } from '../src/db/migrations/index.js'
import { openUpgradedDatabase } from '../src/db/upgrade.js'
import { createNotesStore, THIN_EVERY_MS } from '../src/notes/store.js'
import {
  advanceClock,
  bodiesOfVersions,
  createNote,
  MINUTE,
  saveNote,
  startApp,
  startWithClock,
  tempDataDir,
} from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Moves the server's clock on to 1 a.m. UTC on the next day, so what follows all happens on one day. */
async function startOfNextDay(app: App) {
  const { now } = await advanceClock(app, 0)
  const next = new Date(now)
  next.setUTCHours(25, 0, 0, 0)
  await advanceClock(app, next.getTime() - Date.parse(now))
}

/** A Note with three Versions kept on the same day, holding "milk", "eggs" and "bread", and "butter" as its text. */
async function noteWithThreeVersions(app: App) {
  const id = await createNote(app, 'Shopping', 'milk')
  for (const body of ['eggs', 'bread', 'butter']) {
    await advanceClock(app, 10 * MINUTE)
    await saveNote(app, id, { title: 'Shopping', body })
  }
  expect(await bodiesOfVersions(app, id)).toEqual(['bread', 'eggs', 'milk'])
  return id
}

describe('keeping a Version', () => {
  it('thins out older Versions: only the newest of a day more than 24 hours ago stays', async () => {
    const { app } = await startWithClock()
    await startOfNextDay(app)
    const id = await noteWithThreeVersions(app)
    await advanceClock(app, 2 * DAY)

    await saveNote(app, id, { title: 'Shopping', body: 'cheese' })

    expect(await bodiesOfVersions(app, id)).toEqual(['butter', 'bread'])
  })

  it('keeps every Version from the last 24 hours', async () => {
    const { app } = await startWithClock()
    await startOfNextDay(app)
    const id = await noteWithThreeVersions(app)
    await advanceClock(app, 12 * HOUR)

    await saveNote(app, id, { title: 'Shopping', body: 'cheese' })

    expect(await bodiesOfVersions(app, id)).toEqual(['butter', 'bread', 'eggs', 'milk'])
  })

  it("leaves other Notes' Versions to the sweep", async () => {
    const { app } = await startWithClock()
    await startOfNextDay(app)
    const shopping = await noteWithThreeVersions(app)
    const other = await createNote(app, 'Jobs', 'mow the lawn')
    await advanceClock(app, 2 * DAY)

    await saveNote(app, other, { title: 'Jobs', body: 'wash the car' })

    expect(await bodiesOfVersions(app, shopping)).toEqual(['bread', 'eggs', 'milk'])
    expect(await bodiesOfVersions(app, other)).toEqual(['mow the lawn'])
  })
})

describe('the thinning sweep', () => {
  let closeDb = () => {}
  afterEach(() => {
    vi.useRealTimers()
    closeDb()
  })

  it("thins every Note's older Versions at startup and every THIN_EVERY_MS after, Archived notes' included", () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { db } = openUpgradedDatabase(tempDataDir(), migrations, Fastify().log)
    closeDb = () => db.close()
    // 1 a.m. UTC, so the Versions below are all kept on one day.
    let clock = Date.parse('2026-12-01T01:00:00Z')
    const notes = createNotesStore(db, { now: () => new Date(clock) })
    const save = (id: number, title: string, body: string) => notes.save(id, { title, body }, notes.get(id)!.revision)
    const bodies = (id: number) => notes.versions(id)!.map((v) => notes.version(id, v.id)!.body)
    /** A Note saved with each of `saved`, 10 minutes apart: it holds the last, and a Version of each other. */
    const noteWith = (title: string, ...saved: string[]) => {
      const { id } = notes.create()
      for (const body of saved) {
        save(id, title, body)
        clock += 10 * MINUTE
      }
      expect(bodies(id)).toEqual(saved.slice(0, -1).reverse())
      return id
    }
    const archived = noteWith('Shopping', 'milk', 'eggs', 'bread', 'butter')
    notes.archive(archived)
    const jobs = noteWith('Jobs', 'mow the lawn', 'wash the car', 'weed the garden')

    // Two days on, the server starts: one of each day is kept.
    clock += 2 * DAY
    const stop = notes.startThinning()
    expect(bodies(archived)).toEqual(['bread'])
    expect(bodies(jobs)).toEqual(['wash the car'])

    // A day of Versions kept later, then the next sweeps.
    const later = noteWith('Later', 'one', 'two', 'three')
    clock += 2 * DAY
    vi.advanceTimersByTime(THIN_EVERY_MS - 1)
    expect(bodies(later)).toEqual(['two', 'one'])
    vi.advanceTimersByTime(1)
    expect(bodies(later)).toEqual(['two'])
    expect(notes.get(archived)).toMatchObject({ title: 'Shopping', body: 'butter', archived: true })

    // Stopped, it thins no more.
    stop()
    const last = noteWith('Last', 'a', 'b', 'c')
    clock += 2 * DAY
    vi.advanceTimersByTime(THIN_EVERY_MS)
    expect(bodies(last)).toEqual(['b', 'a'])
  })
})
