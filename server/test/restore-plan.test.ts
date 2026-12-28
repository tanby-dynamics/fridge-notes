// Deciding what a Restore does with each backed-up Note (#55, #56, #57): a pure
// function of the mode, the backed-up Notes and the Notes there before the
// Restore, and which backed-up Notes are Duplicates of which existing ones.
import { describe, expect, it } from 'vitest'
import { groupDuplicates, type PlannedNote } from '../src/backup/duplicates.js'
import { planRestore, type RestorePlan } from '../src/backup/plan.js'

/** How many backed-up Notes the plan adds, has replace an existing Note, and skips. */
const counts = (plan: RestorePlan<PlannedNote>) => ({ added: plan.add.length, replaced: plan.replace.length, skipped: plan.skip.length })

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
    expect(counts(plan)).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })

  it('adds every backed-up Note into an empty app', () => {
    expect(counts(planRestore('keep-both', backedUp, []))).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })
})

const at = (day: number) => `2026-01-${String(day).padStart(2, '0')}T09:00:00.000Z`
const backedUpNote = (title: string | null, created = 20) => ({ title, createdAt: at(created), updatedAt: at(created) })
const existingNote = (id: number, title: string | null, created = 10) => ({ id, title, createdAt: at(created), updatedAt: at(created) })

describe('Duplicate matching', () => {
  const matchesOf = (b: ReturnType<typeof backedUpNote>, e: ReturnType<typeof existingNote>) =>
    groupDuplicates([b], [e]).groups.length === 1

  it('matches the same Title, ignoring letter case and spaces at either end', () => {
    expect(matchesOf(backedUpNote('  shopping LIST '), existingNote(1, 'Shopping list'))).toBe(true)
  })

  it('doesn’t match Titles that differ inside', () => {
    expect(matchesOf(backedUpNote('Shopping  list'), existingNote(1, 'Shopping list'))).toBe(false)
    expect(matchesOf(backedUpNote('Shopping'), existingNote(1, 'Shopping list'))).toBe(false)
  })

  it('matches untitled Notes created at the same moment, and only those', () => {
    expect(matchesOf(backedUpNote(null, 5), existingNote(1, null, 5))).toBe(true)
    expect(matchesOf(backedUpNote(null, 5), existingNote(1, null, 6))).toBe(false)
  })

  it('treats a blank Title as untitled', () => {
    expect(matchesOf(backedUpNote('   ', 5), existingNote(1, null, 5))).toBe(true)
  })

  it('never matches a titled Note with an untitled one, even created at the same moment', () => {
    expect(matchesOf(backedUpNote('Shopping', 5), existingNote(1, null, 5))).toBe(false)
    expect(matchesOf(backedUpNote(null, 5), existingNote(1, 'Shopping', 5))).toBe(false)
  })

  it('groups backed-up Notes by the existing Notes they match, and lists the rest as unmatched, in order', () => {
    const shopping = existingNote(1, 'Shopping')
    const untitled = existingNote(2, null, 3)
    const a = backedUpNote('shopping')
    const b = backedUpNote('Ideas')
    const c = backedUpNote(null, 3)
    const d = backedUpNote('SHOPPING ')
    const e = backedUpNote('ideas')

    expect(groupDuplicates([a, b, c, d, e], [shopping, untitled])).toEqual({
      groups: [
        { existing: [shopping], backedUp: [a, d] },
        { existing: [untitled], backedUp: [c] },
      ],
      // Backed-up Notes never match each other.
      unmatched: [b, e],
    })
  })

  it('puts every existing Note a backed-up Note matches in its group', () => {
    const one = existingNote(1, 'Shopping')
    const two = existingNote(2, 'shopping')
    const a = backedUpNote('Shopping')

    expect(groupDuplicates([a], [one, two]).groups).toEqual([{ existing: [one, two], backedUp: [a] }])
  })
})

describe('planning a Keep existing Restore', () => {
  it('skips every Duplicate and adds every other backed-up Note', () => {
    const plan = planRestore('keep-existing', backedUp, existing)

    expect(plan).toEqual({ add: [backedUp[2]], replace: [], skip: [backedUp[0], backedUp[1]], deleteExisting: false })
    expect(counts(plan)).toEqual({ added: 1, replaced: 0, skipped: 2 })
  })

  it('skips both of two backed-up Notes that match one existing Note', () => {
    const plan = planRestore('keep-existing', [backedUpNote('Shopping'), backedUpNote('SHOPPING')], [existingNote(1, 'shopping')])

    expect(counts(plan)).toEqual({ added: 0, replaced: 0, skipped: 2 })
  })

  it('adds both of two backed-up Notes with the same Title that match no existing Note', () => {
    const twins = [backedUpNote('Ideas'), backedUpNote('ideas')]

    expect(planRestore('keep-existing', twins, [existingNote(1, 'Shopping')])).toEqual({ add: twins, replace: [], skip: [], deleteExisting: false })
  })

  it('adds every backed-up Note into an empty app', () => {
    expect(counts(planRestore('keep-existing', backedUp, []))).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })
})

describe('planning a Replace if newer Restore', () => {
  const saved = <N extends { updatedAt: string }>(note: N, day: number): N => ({ ...note, updatedAt: at(day) })

  it('replaces a matching Note with a Duplicate saved more recently, keeping its id, and adds the unmatched', () => {
    const mine = saved(existingNote(1, 'Shopping'), 10)
    const newer = saved(backedUpNote('shopping'), 11)
    const ideas = backedUpNote('Ideas')

    const plan = planRestore('replace-if-newer', [newer, ideas], [mine])

    expect(plan).toEqual({ add: [ideas], replace: [{ note: newer, existingId: 1 }], skip: [], deleteExisting: false })
    expect(counts(plan)).toEqual({ added: 1, replaced: 1, skipped: 0 })
  })

  it('keeps a matching Note saved more recently than its Duplicate, skipping the Duplicate', () => {
    const older = saved(backedUpNote('Shopping'), 9)

    expect(planRestore('replace-if-newer', [older], [saved(existingNote(1, 'Shopping'), 10)])).toEqual({ add: [], replace: [], skip: [older], deleteExisting: false })
  })

  it('keeps a matching Note saved at the same moment as its Duplicate', () => {
    const same = saved(backedUpNote('Shopping'), 10)

    expect(planRestore('replace-if-newer', [same], [saved(existingNote(1, 'Shopping'), 10)])).toEqual({ add: [], replace: [], skip: [same], deleteExisting: false })
  })

  it('with several matches, replaces only the most recently saved existing Note, with only the most recently saved backed-up Note', () => {
    const oldest = saved(existingNote(1, 'Shopping'), 5)
    const newest = saved(existingNote(2, 'SHOPPING'), 12)
    const middle = saved(existingNote(3, 'shopping'), 8)
    const a = saved(backedUpNote('shopping'), 11)
    const b = saved(backedUpNote('Shopping'), 14)
    const c = saved(backedUpNote(' shopping'), 13)

    const plan = planRestore('replace-if-newer', [a, b, c], [oldest, newest, middle])

    expect(plan).toEqual({ add: [], replace: [{ note: b, existingId: 2 }], skip: [a, c], deleteExisting: false })
  })

  it('with several matches, skips the whole group when the most recently saved existing Note is newer than every backed-up one', () => {
    const a = saved(backedUpNote('Shopping'), 11)
    const b = saved(backedUpNote('shopping'), 13)

    const plan = planRestore('replace-if-newer', [a, b], [saved(existingNote(1, 'Shopping'), 5), saved(existingNote(2, 'Shopping'), 13)])

    expect(plan).toEqual({ add: [], replace: [], skip: [a, b], deleteExisting: false })
  })

  it('treats each group on its own', () => {
    const plan = planRestore('replace-if-newer', backedUp, existing)

    // Shopping's Duplicate is newer; the untitled Note was saved at the same moment.
    expect(plan).toEqual({ add: [backedUp[2]], replace: [{ note: backedUp[0], existingId: 1 }], skip: [backedUp[1]], deleteExisting: false })
  })
})

describe('planning a Replace everything Restore', () => {
  it('adds every backed-up Note, Duplicates included, with no Duplicate check, and deletes every existing Note', () => {
    const plan = planRestore('replace-everything', backedUp, existing)

    expect(plan).toEqual({ add: backedUp, replace: [], skip: [], deleteExisting: true })
    expect(counts(plan)).toEqual({ added: 3, replaced: 0, skipped: 0 })
  })
})
