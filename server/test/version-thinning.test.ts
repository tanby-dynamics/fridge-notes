// Thinning older Versions (#73, ADR 0006), through the API: whenever a Version
// is kept, every Note's older Versions are thinned, Archived notes' included,
// and no Note's current Title and text change. The rule itself is tried with
// fixed times in thinning.test.ts. The server's clock is moved on by hand
// through the test clock (TEST_CLOCK).
import { describe, expect, it } from 'vitest'
import { advanceClock, archiveNote, createNote, saveNote, startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const startWithClock = () => startApp({ env: { TEST_CLOCK: '1' } })

const versionsOf = async (app: App, id: number) => {
  const res = await app.inject({ method: 'GET', url: `/api/notes/${id}/versions` })
  expect(res.statusCode).toBe(200)
  return res.json() as Array<{ id: number; keptAt: string }>
}

const bodiesOf = async (app: App, id: number) =>
  Promise.all(
    (await versionsOf(app, id)).map(
      async (v) => (await app.inject({ method: 'GET', url: `/api/notes/${id}/versions/${v.id}` })).json().body,
    ),
  )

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
  expect(await bodiesOf(app, id)).toEqual(['bread', 'eggs', 'milk'])
  return id
}

describe('keeping a Version', () => {
  it('thins out older Versions: only the newest of a day more than 24 hours ago stays', async () => {
    const { app } = await startWithClock()
    await startOfNextDay(app)
    const id = await noteWithThreeVersions(app)
    await advanceClock(app, 2 * DAY)

    await saveNote(app, id, { title: 'Shopping', body: 'cheese' })

    expect(await bodiesOf(app, id)).toEqual(['butter', 'bread'])
  })

  it('keeps every Version from the last 24 hours', async () => {
    const { app } = await startWithClock()
    await startOfNextDay(app)
    const id = await noteWithThreeVersions(app)
    await advanceClock(app, 12 * HOUR)

    await saveNote(app, id, { title: 'Shopping', body: 'cheese' })

    expect(await bodiesOf(app, id)).toEqual(['butter', 'bread', 'eggs', 'milk'])
  })

  it("thins an Archived note's Versions too, and leaves every Note's Title and text alone", async () => {
    const { app } = await startWithClock()
    await startOfNextDay(app)
    const archived = await noteWithThreeVersions(app)
    await archiveNote(app, archived)
    const other = await createNote(app, 'Jobs', 'mow the lawn')
    await advanceClock(app, 2 * DAY)

    await saveNote(app, other, { title: 'Jobs', body: 'wash the car' })

    expect(await bodiesOf(app, archived)).toEqual(['bread'])
    const note = (await app.inject({ method: 'GET', url: `/api/notes/${archived}` })).json()
    expect(note).toMatchObject({ title: 'Shopping', body: 'butter', archived: true })
    expect(await bodiesOf(app, other)).toEqual(['mow the lawn'])
  })
})
