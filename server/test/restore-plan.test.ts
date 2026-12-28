// Deciding what a Restore does with each backed-up Note (#55): a pure function
// of the mode, the backed-up Notes and the Notes there before the Restore.
import { describe, expect, it } from 'vitest'
import { planRestore, summaryOf } from '../src/backup/plan.js'

const existing = [
  { id: 1, title: 'Shopping', createdAt: '2026-01-01T09:00:00.000Z', updatedAt: '2026-02-01T09:00:00.000Z' },
  { id: 2, title: null, createdAt: '2026-01-02T09:00:00.000Z', updatedAt: '2026-01-02T09:00:00.000Z' },
]

const backedUp = [
  // A Duplicate of Note 1: same Title but for case and spaces.
  { title: '  shopping ', createdAt: '2025-12-01T09:00:00.000Z', updatedAt: '2026-03-01T09:00:00.000Z' },
  // A Duplicate of Note 2: untitled, created at the same moment.
  { title: null, createdAt: '2026-01-02T09:00:00.000Z', updatedAt: '2026-01-02T09:00:00.000Z' },
  { title: 'Ideas', createdAt: '2025-11-01T09:00:00.000Z', updatedAt: '2025-11-01T09:00:00.000Z' },
]

describe('planning a Keep both Restore', () => {
  it('adds every backed-up Note, Duplicates included, and replaces or skips none', () => {
    const plan = planRestore('keep-both', backedUp, existing)

    expect(plan).toEqual({ add: backedUp, replace: [], skip: [], deleteExisting: false })
    expect(summaryOf(plan)).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })

  it('adds every backed-up Note into an empty app', () => {
    expect(summaryOf(planRestore('keep-both', backedUp, []))).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })
})

describe('planning a Replace everything Restore', () => {
  it('adds every backed-up Note, Duplicates included, with no Duplicate check, and deletes every existing Note', () => {
    const plan = planRestore('replace-everything', backedUp, existing)

    expect(plan).toEqual({ add: backedUp, replace: [], skip: [], deleteExisting: true })
    expect(summaryOf(plan)).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })
})
