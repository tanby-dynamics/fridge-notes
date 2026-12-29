// Which backed-up Notes are Duplicates of which existing Notes (#56,
// GLOSSARY.md). Both have the same Title, ignoring letter case and spaces at
// either end, or both are untitled and were created at the same moment; a
// titled Note never matches an untitled one. Matching that way is an
// equivalence, so each Note gets a key and Notes with equal keys match.
// Backed-up Notes are only ever compared with existing Notes, never with each
// other: two backed-up Notes with the same Title and no existing match are
// both unmatched. Keep existing skips every grouped Note; Replace if newer
// (#57) picks within each group.
import { normaliseTitle } from '@fridge-notes/shared'

/** What matching and a Restore's plan need of a backed-up Note. */
export interface PlannedNote {
  /** null when untitled. */
  title: string | null
  /** ISO 8601, UTC. */
  createdAt: string
  /** When it was last saved: ISO 8601, UTC. */
  updatedAt: string
}

/** What matching and a Restore's plan need of a Note already there. */
export interface ExistingNote extends PlannedNote {
  id: number
}

/** Backed-up Notes that are Duplicates of the same existing Notes. */
export interface DuplicateGroup<T extends PlannedNote> {
  /** The existing Notes they match, in the order given: at least one. */
  existing: ExistingNote[]
  /** The backed-up Notes that match them, in the order given: at least one. */
  backedUp: T[]
}

export interface Duplicates<T extends PlannedNote> {
  /** One per set of matching existing Notes that some backed-up Note matches, in order of its first backed-up Note. */
  groups: DuplicateGroup<T>[]
  /** Backed-up Notes that match no existing Note, in the order given. */
  unmatched: T[]
}

/** Equal for two Notes exactly when they match. */
const duplicateKey = (note: PlannedNote): string => {
  const title = normaliseTitle(note.title)
  return title === null ? `untitled ${note.createdAt}` : `titled ${title.toLowerCase()}`
}

/** Groups backed-up Notes by the existing Notes they are Duplicates of. */
export function groupDuplicates<T extends PlannedNote>(backedUp: readonly T[], existing: readonly ExistingNote[]): Duplicates<T> {
  const existingByKey = new Map<string, ExistingNote[]>()
  for (const note of existing) {
    const key = duplicateKey(note)
    const same = existingByKey.get(key)
    if (same) same.push(note)
    else existingByKey.set(key, [note])
  }
  const groups = new Map<string, DuplicateGroup<T>>()
  const unmatched: T[] = []
  for (const note of backedUp) {
    const key = duplicateKey(note)
    const matches = existingByKey.get(key)
    if (!matches) {
      unmatched.push(note)
      continue
    }
    const group = groups.get(key)
    if (group) group.backedUp.push(note)
    else groups.set(key, { existing: matches, backedUp: [note] })
  }
  return { groups: [...groups.values()], unmatched }
}
