// Thinning older Versions (#73, ADR 0006), as a rule over when each one was
// kept, with fixed times: every Version from the last day, then the newest of
// each day for a month, then the newest of each week. Days and weeks are UTC,
// and a week starts on Monday.
import { describe, expect, it } from 'vitest'
import { versionsToThin } from '../src/notes/thinning.js'

const HOUR = 3_600_000
const DAY = 24 * HOUR

// A Wednesday afternoon.
const NOW = new Date('2026-12-30T15:00:00.000Z')

/** Versions kept at these times, with ids 1, 2, 3… in the order given. */
const kept = (...times: string[]) => times.map((keptAt, i) => ({ id: i + 1, keptAt: new Date(keptAt).toISOString() }))

/** Versions kept this long before NOW, with ids 1, 2, 3… in the order given. */
const keptAgo = (...ages: number[]) => kept(...ages.map((ms) => new Date(NOW.getTime() - ms).toISOString()))

const thinned = (versions: Array<{ id: number; keptAt: string }>) => versionsToThin(versions, NOW).sort((a, b) => a - b)

describe('thinning a Note’s Versions', () => {
  it('keeps every Version from the last 24 hours', () => {
    expect(thinned(keptAgo(1 * HOUR, 1.5 * HOUR, 12 * HOUR, 23 * HOUR, DAY - 1))).toEqual([])
  })

  it('keeps only the newest of each day from 1 to 30 days old', () => {
    const versions = kept(
      '2026-12-27T08:00:00Z',
      '2026-12-27T19:30:00Z', // the newest of the 27th
      '2026-12-27T12:00:00Z',
      '2026-12-26T23:59:59Z', // alone on the 26th
    )

    expect(thinned(versions)).toEqual([1, 3])
  })

  it('keeps only the newest of each week, Monday to Sunday, once older than 30 days', () => {
    const versions = kept(
      '2026-11-02T09:00:00Z', // Monday
      '2026-11-05T09:00:00Z',
      '2026-11-08T23:00:00Z', // Sunday: the newest of that week
      '2026-11-09T00:00:00Z', // Monday: alone in the next week
    )

    expect(thinned(versions)).toEqual([1, 2])
  })

  it('treats a Version exactly 24 hours old as a day old', () => {
    // Both from the same day, but only the older one is past the last 24 hours.
    const versions = kept('2026-12-29T14:00:00Z', '2026-12-29T15:00:00Z', '2026-12-29T15:00:00.001Z')

    expect(thinned(versions)).toEqual([1])
  })

  it('keeps every Version from the last 24 hours, even when an older one shares its day', () => {
    // 15:00 yesterday is a day old; 15:30 yesterday isn't.
    const versions = kept('2026-12-29T15:00:00Z', '2026-12-29T15:30:00Z', '2026-12-29T16:00:00Z')

    expect(thinned(versions)).toEqual([])
  })

  it('treats a Version exactly 30 days old as kept one a day, and an older one as kept one a week', () => {
    // 30 days before NOW is Monday 30 November, 15:00.
    const versions = kept(
      '2026-11-30T15:00:00Z', // 30 days old: the newest of its day
      '2026-11-30T14:00:00Z', // older than 30 days: the newest of its week, alone with…
      '2026-11-30T09:00:00Z', // …this one, the same Monday
      '2026-11-29T20:00:00Z', // Sunday: the week before
    )

    expect(thinned(versions)).toEqual([3])
  })

  it('keeps the newer of two Versions kept at the same moment by its id', () => {
    const versions = kept('2026-12-20T10:00:00Z', '2026-12-20T10:00:00Z')

    expect(thinned(versions)).toEqual([1])
  })

  it('thins a Note whose Versions span several months', () => {
    const versions = [
      // The last day: all kept.
      ...keptAgo(1 * HOUR, 3 * HOUR, 20 * HOUR),
      // Two days ago, three times: only 4 is kept. Three days ago: 7 is kept.
      ...keptAgo(2 * DAY - 4 * HOUR, 2 * DAY, 2 * DAY + 4 * HOUR, 3 * DAY),
      // 1 to 6 September, all in the week from Monday 31 August: only the newest, 11, is kept.
      ...kept('2026-09-01T10:00:00Z', '2026-09-03T10:00:00Z', '2026-09-05T10:00:00Z', '2026-09-06T23:00:00Z'),
      // 14 August, a Friday, and 10 August, the Monday of that week: 12 is kept.
      ...kept('2026-08-14T10:00:00Z', '2026-08-10T08:00:00Z'),
      // 1 June, alone in its week: kept.
      ...kept('2026-06-01T10:00:00Z'),
    ].map((v, i) => ({ ...v, id: i + 1 }))

    expect(thinned(versions)).toEqual([5, 6, 8, 9, 10, 13])
  })

  it('thins nothing from a Note with no Versions', () => {
    expect(versionsToThin([], NOW)).toEqual([])
  })
})
