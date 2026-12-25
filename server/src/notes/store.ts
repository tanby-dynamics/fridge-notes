// Notes store: the one module that reads and writes Notes. It owns the Current
// note invariant: exactly one Current note always exists.
import { normaliseTitle, type NoteSummary, type NoteText, type SearchResult } from '@fridge-notes/shared'
import { reclaimSpace, type Db } from '../db/database.js'
import { OWN_ATTACHMENT_IDS, ownAttachmentIds } from '../note-text/own-attachments.js'
import { previewOf } from '../note-text/preview.js'
import { createSearchIndex, type SearchIndex } from '../search/index.js'

export interface Note extends NoteText {
  id: number
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  /** Goes up on every save. */
  revision: number
}

export interface NotesStore {
  /** The Current note, creating an empty Note first if there are none. */
  current(): Note
  /** Makes a Note the Current note. undefined (and no change) when there's no such Note. */
  setCurrent(id: number): Note | undefined
  /**
   * The Latest edited note: the one most recently created or saved, by anyone.
   * Creates an empty Note first if there are none.
   */
  latestEdited(): Note
  /** Creates an empty, untitled Note and makes it the Current note. */
  create(): Note
  /** Every Note, newest created first. Editing a Note never moves it. */
  list(): NoteSummary[]
  /** undefined when there's no such Note. */
  get(id: number): Note | undefined
  /** Saves the Title and body; the last write wins. undefined when there's no such Note. */
  save(id: number, content: NoteText): Note | undefined
  /**
   * The Notes matching what someone typed (every word must start a word in the
   * Title, body or an Attachment's filename), newest created first.
   */
  search(q: string): SearchResult[]
  /**
   * Deletes a Note with its Attachments and its search row, then hands the
   * freed space back. Returns what the deleting Device shows next: the Latest
   * edited note among those that remain, or a new empty Note when none remain.
   * The shared Current note moves there too if it was the deleted Note.
   * undefined (and no change) when there's no such Note.
   */
  delete(id: number): Note | undefined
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

  const selectLatestEdited = db.prepare<[], NoteRow>(
    'SELECT * FROM notes ORDER BY updated_at DESC, id DESC LIMIT 1',
  )
  const selectLatestEditedOther = db.prepare<[number], NoteRow>(
    'SELECT * FROM notes WHERE id != ? ORDER BY updated_at DESC, id DESC LIMIT 1',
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
       ${OWN_ATTACHMENT_IDS} AS attachment_ids
     FROM notes
     ORDER BY created_at DESC, id DESC`,
  )

  const list = (): NoteSummary[] =>
    selectList.all().map((row) => ({
      id: row.id,
      title: row.title,
      preview: previewOf(row.head, ownAttachmentIds(row.attachment_ids)),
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
  const save = db.transaction((id: number, { title, body }: NoteText): Note | undefined => {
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

  const latestEdited = db.transaction((): Note => {
    const row = selectLatestEdited.get()
    return row ? toNote(row) : create()
  })

  const remove = db.transaction((id: number): Note | undefined => {
    if (!selectNote.get(id)) return undefined
    const fallback = selectLatestEditedOther.get(id)
    // create() makes the new Note the shared Current note too.
    const after = fallback ? toNote(fallback) : create()
    // The shared Current note moves first: current_note's reference to it doesn't cascade.
    if (selectCurrentId.get()?.note_id === id) setCurrent.run(after.id)
    deleteNoteRow.run(id)
    searchIndex.remove(id)
    return after
  })

  return {
    current: () => current(),
    latestEdited: () => latestEdited(),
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
      // Freed pages go back to the filesystem, after the transaction has committed.
      if (after) reclaimSpace(db)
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
