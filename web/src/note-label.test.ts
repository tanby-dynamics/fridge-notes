// The time labels (#69): when Previous versions says each Version was kept.
import { describe, expect, it } from 'vitest'
import { keptTimeLabel } from './note-label'

describe('keptTimeLabel', () => {
  // A Wednesday.
  const now = new Date(2026, 11, 30, 16, 0)
  // In the Device's own time format.
  const at905 = String.raw`(09:05|9:05\s?am)`

  it('says Today, with the time, for a Version kept today', () => {
    const kept = new Date(2026, 11, 30, 14, 5)

    expect(keptTimeLabel(kept.toISOString(), now)).toMatch(/^Today (14:05|2:05\s?pm)$/i)
  })

  it('says Yesterday, with the time, for one kept yesterday, even less than 24 hours ago', () => {
    expect(keptTimeLabel(new Date(2026, 11, 29, 9, 5).toISOString(), now)).toMatch(new RegExp(`^Yesterday ${at905}$`, 'i'))
    expect(keptTimeLabel(new Date(2026, 11, 29, 23, 59).toISOString(), now)).toMatch(/^Yesterday /)
  })

  it('gives the weekday, with the time, for one kept in the last 7 days', () => {
    expect(keptTimeLabel(new Date(2026, 11, 28, 9, 5).toISOString(), now)).toMatch(new RegExp(`^Mon ${at905}$`, 'i'))
    expect(keptTimeLabel(new Date(2026, 11, 24, 9, 5).toISOString(), now)).toMatch(new RegExp(`^Thu ${at905}$`, 'i'))
  })

  it('gives the day, with no time, for one kept a week ago or more', () => {
    expect(keptTimeLabel(new Date(2026, 11, 23, 9, 5).toISOString(), now)).toMatch(/^23 Dec$|^Dec 23$/)
    expect(keptTimeLabel(new Date(2026, 11, 3, 14, 5).toISOString(), now)).toMatch(/^3 Dec$|^Dec 3$/)
  })

  it('gives the year too for one kept in another year', () => {
    expect(keptTimeLabel(new Date(2025, 11, 3, 14, 5).toISOString(), now)).toMatch(/2025/)
  })
})
