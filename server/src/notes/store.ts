// Notes store: the one module that reads and writes Notes. It owns the Current
// note invariant: exactly one Current note always exists.
import type { Db } from '../db/database.js'
import { previewOf } from '../note-text/preview.js'
import { createSearchIndex, type SearchIndex, type SnippetPart } from '../search/index.js'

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

/** One row of the notes list. */
export interface NoteSummary {
  id: number
  title: string | null
  /** One line of the body's text; empty when there's none. */
  preview: string
  /** ISO 8601, UTC. */
  createdAt: string
}

export interface NotesStore {
  /** The Current note, creating an empty Note first if there are none. */
  current(): Note
  /** Makes a Note the Current note. undefined (and no change) when there's no such Note. */
  setCurrent(id: number): Note | undefined
  /** Creates an empty, untitled Note and makes it the Current note. */
  create(): Note
  /** Every Note, newest created first. Editing a Note never moves it. */
  list(): NoteSummary[]
  /** undefined when there's no such Note. */
  get(id: number): Note | undefined
  /** Saves the Title and body; the last write wins. undefined when there's no such Note. */
  save(id: number, content: NoteContent): Note | undefined
  /**
   * The Notes matching what someone typed (every word must start a word in the
   * Title, body or an Attachment's filename), newest created first.
   */
  search(q: string): SearchResult[]
  /**
   * Deletes a Note with its Attachments and its search row, then hands the
   * freed space back. Returns the Current note afterwards: unchanged, or the
   * newest created remaining Note when the Current note was deleted, or a new
   * empty Note when none remain. undefined (and no change) when there's no such Note.
   */
  delete(id: number): Note | undefined
}

/** A row of the notes list that matched a search. */
export interface SearchResult extends NoteSummary {
  /** Why it matched, with the matching words marked. */
  snippet: SnippetPart[]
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

export interface NotesStoreOptions {
  /** Shared with the Attachment store, which reindexes a Note when an upload completes. */
  searchIndex?: SearchIndex
  /** The clock. Only tests replace it. */
  now?: () => Date
}

export function createNotesStore(
  db: Db,
  { searchIndex = createSearchIndex(db), now = () => new Date() }: NotesStoreOptions = {},
): NotesStore {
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

  const selectNewestOther = db.prepare<[number], NoteRow>(
    'SELECT * FROM notes WHERE id != ? ORDER BY created_at DESC, id DESC LIMIT 1',
  )
  // Its Attachments, their chunks (and Image variants) go by ON DELETE CASCADE.
  const deleteNoteRow = db.prepare<[number]>('DELETE FROM notes WHERE id = ?')

  const selectList = db.prepare<
    [],
    { id: number; title: string | null; head: string; created_at: string; attachment_ids: string | null }
  >(
    // The head of the body is plenty for a one-line preview. The Note's
    // complete Attachments decide which of its tokens count.
    `SELECT id, title, substr(body, 1, 2000) AS head, created_at,
       (SELECT group_concat(a.id) FROM attachments a WHERE a.note_id = notes.id AND a.status = 'complete') AS attachment_ids
     FROM notes
     ORDER BY created_at DESC, id DESC`,
  )

  const list = (): NoteSummary[] =>
    selectList.all().map((row) => ({
      id: row.id,
      title: row.title,
      preview: previewOf(row.head, new Set(row.attachment_ids?.split(',').map(Number))),
      createdAt: row.created_at,
    }))

  const create = db.transaction((): Note => {
    const stamp = now().toISOString()
    const created = insertNote.get(stamp, stamp)!
    searchIndex.reindex(created.id)
    setCurrent.run(created.id)
    return toNote(created)
  })

  // The Note and its search row change together, or not at all.
  const save = db.transaction((id: number, { title, body }: NoteContent): Note | undefined => {
    const row = updateNote.get(normaliseTitle(title), body, now().toISOString(), id)
    if (!row) return undefined
    searchIndex.reindex(id)
    return toNote(row)
  })

  const current = db.transaction((): Note => {
    const pointer = selectCurrentId.get()
    const existing = pointer && selectNote.get(pointer.note_id)
    return existing ? toNote(existing) : create()
  })

  const remove = db.transaction((id: number): Note | undefined => {
    if (!selectNote.get(id)) return undefined
    // The Current note moves first: current_note's reference to it doesn't cascade.
    let after = current()
    if (after.id === id) {
      const fallback = selectNewestOther.get(id)
      if (fallback) {
        setCurrent.run(fallback.id)
        after = toNote(fallback)
      } else {
        after = create()
      }
    }
    deleteNoteRow.run(id)
    searchIndex.remove(id)
    return after
  })

  return {
    current: () => current(),
    create: () => create(),
    setCurrent(id) {
      const row = selectNote.get(id)
      if (!row) return undefined
      setCurrent.run(id)
      return toNote(row)
    },
    list: () => list(),
    get(id) {
      const row = selectNote.get(id)
      return row && toNote(row)
    },
    save: (id, content) => save(id, content),
    delete(id) {
      const after = remove(id)
      // Freed pages go back to the filesystem (auto_vacuum is INCREMENTAL,
      // ADR 0001). It runs after the transaction has committed.
      if (after) db.pragma('incremental_vacuum')
      return after
    },
    search(q) {
      // Both are newest created first. The list is a household's worth of rows.
      const hits = new Map(searchIndex.search(q).map((hit) => [hit.id, hit.snippet]))
      return list().flatMap((n) => {
        const snippet = hits.get(n.id)
        return snippet ? [{ ...n, snippet }] : []
      })
    },
  }
}
