// Versions (ADR 0006): a Note's past Title and text, kept now and then while
// it's edited. The notes store decides when one is kept, inside the save that
// replaces it; this module keeps it, thins out older ones (thinning.ts), and
// reads them back for Previous versions. Keeping one thins only its own
// Note's; a sweep (the notes store's startThinning) thins every Note's.
import { sameText, type NoteText, type Version, type VersionSummary } from '@fridge-notes/shared'
import type { Db } from '../db/database.js'
import { versionsToThin, type KeptVersion } from './thinning.js'

/** A save that arrives after the Note has gone this long without one keeps what it replaces. */
export const IDLE_GAP_MS = 10 * 60_000
/** Someone editing without ever pausing for IDLE_GAP_MS still gets a Version at least this often. */
export const LONG_SESSION_MS = 30 * 60_000

export interface Versions {
  /**
   * A Version of a Note is due `at`: keeps its Title and text as one. Not
   * when it's identical to the Version kept just before it, or empty: there'd
   * be nothing to get back. Kept or not, LONG_SESSION_MS to the next one count
   * from `at`. Then thins out the Note's older Versions, as of `at`.
   * Synchronous, for the transaction of the save that replaces it.
   */
  keep(noteId: number, text: NoteText, at: Date): void
  /** Thins out every Note's older Versions, Archived notes' included, as of `now`. */
  thinAll(now: Date): void
  /** When a Version of the Note was last due, kept or not (ISO 8601, UTC); undefined when none has been. */
  lastDueAt(noteId: number): string | undefined
  /** A Note's Versions, newest first. */
  list(noteId: number): VersionSummary[]
  /** One of a Note's Versions, with its Title and text; undefined when it has no such Version. */
  get(noteId: number, versionId: number): Version | undefined
}

interface VersionRow {
  id: number
  title: string | null
  body: string
  kept_at: string
}

const NEWEST_FIRST = 'ORDER BY kept_at DESC, id DESC'

export function createVersions(db: Db): Versions {
  const insertVersion = db.prepare<[number, string | null, string, string]>(
    'INSERT INTO versions (note_id, title, body, kept_at) VALUES (?, ?, ?, ?)',
  )
  const selectNewest = db.prepare<[number], VersionRow>(`SELECT * FROM versions WHERE note_id = ? ${NEWEST_FIRST} LIMIT 1`)
  const selectAll = db.prepare<[number], { id: number; kept_at: string }>(
    `SELECT id, kept_at FROM versions WHERE note_id = ? ${NEWEST_FIRST}`,
  )
  const selectOne = db.prepare<[number, number], VersionRow>('SELECT * FROM versions WHERE note_id = ? AND id = ?')
  const selectEvery = db.prepare<[], { id: number; note_id: number; kept_at: string }>(
    'SELECT id, note_id, kept_at FROM versions',
  )
  const deleteVersion = db.prepare<[number]>('DELETE FROM versions WHERE id = ?')
  const selectDueAt = db.prepare<[number], { version_due_at: string | null }>('SELECT version_due_at FROM notes WHERE id = ?')
  const updateDueAt = db.prepare<[string, number]>('UPDATE notes SET version_due_at = ? WHERE id = ?')

  const thin = (kept: readonly KeptVersion[], now: Date) => {
    for (const id of versionsToThin(kept, now)) deleteVersion.run(id)
  }

  return {
    keep(noteId, text, at) {
      updateDueAt.run(at.toISOString(), noteId)
      if (text.title === null && text.body === '') return
      const newest = selectNewest.get(noteId)
      if (newest && sameText(newest, text)) return
      insertVersion.run(noteId, text.title, text.body, at.toISOString())
      thin(
        selectAll.all(noteId).map((row) => ({ id: row.id, keptAt: row.kept_at })),
        at,
      )
    },
    thinAll(now) {
      const byNote = new Map<number, KeptVersion[]>()
      for (const row of selectEvery.all()) {
        const kept = byNote.get(row.note_id) ?? []
        kept.push({ id: row.id, keptAt: row.kept_at })
        byNote.set(row.note_id, kept)
      }
      for (const kept of byNote.values()) thin(kept, now)
    },
    lastDueAt: (noteId) => selectDueAt.get(noteId)?.version_due_at ?? undefined,
    list: (noteId) => selectAll.all(noteId).map((row) => ({ id: row.id, keptAt: row.kept_at })),
    get(noteId, versionId) {
      const row = selectOne.get(noteId, versionId)
      return row && { id: row.id, keptAt: row.kept_at, title: row.title, body: row.body }
    },
  }
}
