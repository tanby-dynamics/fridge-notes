// Deciding what a Restore does with each backed-up Note (#55, #56, #57): add it, have it
// replace an existing Note, or skip it. A pure function of the mode, the
// backed-up Notes and the Notes there before the Restore started, so each
// mode's rules are tested on their own. Backed-up Notes are compared only with
// those existing Notes, never with each other (GLOSSARY.md, Duplicate).
//
// Keep both adds every backed-up Note; Keep existing skips the Duplicates found
// by duplicates.ts. Replace if newer picks within those Duplicate groups;
// Replace everything adds every Note, with no Duplicate check, and leaves the
// deleting to the final transaction.
import type { RestoreMode, RestoreSummary } from '@fridge-notes/shared'
import { groupDuplicates } from './duplicates.js'

/** What the plan needs of a backed-up Note. */
export interface PlannedNote {
  /** null when untitled. */
  title: string | null
  /** ISO 8601, UTC. */
  createdAt: string
  /** When it was last saved: ISO 8601, UTC. */
  updatedAt: string
}

/** What the plan needs of a Note already there. */
export interface ExistingNote extends PlannedNote {
  id: number
}

export interface RestorePlan<T extends PlannedNote> {
  /** Backed-up Notes to add as new Notes. */
  add: T[]
  /** Backed-up Notes that replace an existing Note in place, keeping its id. */
  replace: Array<{ note: T; existingId: number }>
  /** Backed-up Notes left out. */
  skip: T[]
  /**
   * Delete every Note but those the Restore adds, Archived notes included,
   * with its Attachments, in the final transaction: every Note there by then,
   * not only those the plan was given.
   */
  deleteExisting: boolean
}

export function planRestore<T extends PlannedNote>(
  mode: RestoreMode,
  backedUp: readonly T[],
  existing: readonly ExistingNote[],
): RestorePlan<T> {
  switch (mode) {
    case 'keep-both':
      void existing // Keep both never compares
      return { add: [...backedUp], replace: [], skip: [], deleteExisting: false }
    case 'keep-existing': {
      const { unmatched } = groupDuplicates(backedUp, existing)
      const add = new Set(unmatched)
      return { add: unmatched, replace: [], skip: backedUp.filter((note) => !add.has(note)), deleteExisting: false }
    }
    case 'replace-if-newer': {
      const { groups, unmatched } = groupDuplicates(backedUp, existing)
      const replace: RestorePlan<T>['replace'] = []
      for (const group of groups) {
        const note = mostRecentlySaved(group.backedUp)
        const mine = mostRecentlySaved(group.existing)
        // A tie keeps the existing Note.
        if (note.updatedAt > mine.updatedAt) replace.push({ note, existingId: mine.id })
      }
      const kept = new Set([...unmatched, ...replace.map((r) => r.note)])
      return { add: unmatched, replace, skip: backedUp.filter((note) => !kept.has(note)), deleteExisting: false }
    }
    case 'replace-everything':
      return { add: [...backedUp], replace: [], skip: [], deleteExisting: true }
  }
}

/**
 * The Note saved last. ISO 8601 UTC times compare as strings. Ties go to the
 * later one in the list: for existing Notes, the higher id, as for the Latest
 * edited note.
 */
const mostRecentlySaved = <N extends PlannedNote>(notes: readonly N[]): N =>
  notes.reduce((latest, note) => (note.updatedAt >= latest.updatedAt ? note : latest))

/** The counts a Restore reports for a plan it applied. */
export const summaryOf = (plan: RestorePlan<PlannedNote>): RestoreSummary => ({
  added: plan.add.length,
  replaced: plan.replace.length,
  skipped: plan.skip.length,
})
