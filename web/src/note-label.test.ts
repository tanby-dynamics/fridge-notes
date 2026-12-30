// The time labels (#69): when Previous versions says each Version was kept.
import { describe, expect, it } from 'vitest'
import { keptTimeLabel } from './note-label'

describe('keptTimeLabel', () => {
  const now = new Date(2026, 11, 30, 16, 0)

  it('says Today, with the time, for a Version kept today', () => {
    const kept = new Date(2026, 11, 30, 14, 5)

    // In the Device's own time format.
    expect(keptTimeLabel(kept.toISOString(), now)).toMatch(/^Today (14:05|2:05\s?pm)$/i)
  })

  it('gives the day for one kept before today', () => {
    expect(keptTimeLabel(new Date(2026, 11, 3, 14, 5).toISOString(), now)).toMatch(/^3 Dec$|^Dec 3$/)
  })

  it('gives the year too for one kept in another year', () => {
    expect(keptTimeLabel(new Date(2025, 11, 3, 14, 5).toISOString(), now)).toMatch(/2025/)
  })
})
