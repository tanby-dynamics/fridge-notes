// Notes store: the one module that reads and writes Notes. It owns the Current
// note invariant: exactly one Current note always exists.
import type { Db } from '../db/database.js'

export interface Note {
  id: number
  /** null when the Note is untitled. */
  title: string | null
  /** Plain text, one line per paragraph (ADR 0003). */
  body: string
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  /** Goes up on every save. */
  revision: number
}

export interface NoteContent {
  title: string | null
  body: string
}

export interface NotesStore {
  /** The Current note, creating an empty Note first if there are none. */
  current(): Note
  /** undefined when there's no such Note. */
  get(id: number): Note | undefined
  /** Saves the Title and body; the last write wins. undefined when there's no such Note. */
  save(id: number, content: NoteContent): Note | undefined
}

interface NoteRow {
  id: number
  title: string | null
  body: string
  created_at: string
  updated_at: string
  revision: number
}

const toNote = (row: NoteRow): Note => ({
  id: row.id,
  title: row.title,
  body: row.body,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  revision: row.revision,
})

/** An empty or blank Title is stored as null. */
export const normaliseTitle = (title: string | null): string | null =>
  title === null || title.trim() === '' ? null : title.trim()

export function createNotesStore(db: Db, now: () => Date = () => new Date()): NotesStore {
  const selectNote = db.prepare<[number], NoteRow>('SELECT * FROM notes WHERE id = ?')
  const selectCurrentId = db.prepare<[], { note_id: number }>('SELECT note_id FROM current_note WHERE id = 1')
  const insertNote = db.prepare<[string, string], NoteRow>(
    `INSERT INTO notes (title, body, created_at, updated_at) VALUES (NULL, '', ?, ?) RETURNING *`,
  )
  const setCurrent = db.prepare<[number]>(
    `INSERT INTO current_note (id, note_id) VALUES (1, ?)
     ON CONFLICT (id) DO UPDATE SET note_id = excluded.note_id`,
  )
  const updateNote = db.prepare<[string | null, string, string, number], NoteRow>(
    `UPDATE notes SET title = ?, body = ?, updated_at = ?, revision = revision + 1
     WHERE id = ? RETURNING *`,
  )

  const current = db.transaction((): Note => {
    const pointer = selectCurrentId.get()
    const existing = pointer && selectNote.get(pointer.note_id)
    if (existing) return toNote(existing)
    const stamp = now().toISOString()
    const created = insertNote.get(stamp, stamp)!
    setCurrent.run(created.id)
    return toNote(created)
  })

  return {
    current: () => current(),
    get(id) {
      const row = selectNote.get(id)
      return row && toNote(row)
    },
    save(id, { title, body }) {
      const row = updateNote.get(normaliseTitle(title), body, now().toISOString(), id)
      return row && toNote(row)
    },
  }
}
