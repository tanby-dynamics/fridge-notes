// Notes store: the one module that reads and writes Notes. It keeps no Current
// note: each Device remembers its own, falling back to the Latest edited note.
import {
  normaliseTitle,
  type ListOptions,
  type SaveOutcome,
  type NoteSummary,
  type NoteText,
  type SearchResult,
  type Version,
  type VersionSummary,
} from '@fridge-notes/shared'
import { reclaimSpace, type Db } from '../db/database.js'
import { OWN_ATTACHMENT_IDS, ownAttachmentIds } from '../note-text/own-attachments.js'
import { previewOf } from '../note-text/preview.js'
import { createSearchIndex, type SearchIndex } from '../search/index.js'
import { createVersions, IDLE_GAP_MS, LONG_SESSION_MS } from './versions.js'

export interface Note extends NoteText {
  id: number
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  /** Goes up on every save, and when a Restore replaces it. A save names the one it started from. */
  revision: number
  /** Put away: never the Latest edited note, and left out of the notes list and search unless they ask for Archived notes. */
  archived: boolean
  /** Kept at the top of the notes list, and of search results it matches, for every Device. */
  pinned: boolean
}

/** How a save was sent (SaveRequest). */
export interface SaveOptions {
  /** Names the save, so one sent again isn't saved twice. */
  saveId?: string
  /** It's a Revert: what it replaces is kept as a Version, whatever the time. */
  revert?: boolean
}

export interface NotesStore {
  /**
   * The Latest edited note: the one most recently created or saved, by anyone,
   * never an Archived note. Creates an empty Note first if there are none.
   */
  latestEdited(): Note
  /** Creates an empty, untitled Note. */
  create(): Note
  /**
   * Every Note but the Archived ones: the Pinned notes first, then the rest,
   * each newest created first. Editing a Note never moves it. With
   * `includeArchived`, the Archived notes too.
   */
  list(options?: ListOptions): NoteSummary[]
  /** undefined when there's no such Note. */
  get(id: number): Note | undefined
  /**
   * Saves the Title and body, started from `baseRevision`. When the Note has
   * moved on since then, the save is refused and nothing changes: the Note as
   * it is now comes back as `stale`, for the Device to merge with (ADR 0005).
   * A save named by a `saveId` the Note has been through already changes
   * nothing either, and comes back `saved` with the Note as it is now.
   * A save that arrives after the Note has gone IDLE_GAP_MS without one keeps
   * the Title and text it replaces as a Version (ADR 0006), and so does one
   * that arrives LONG_SESSION_MS after a Version was last due, kept or not,
   * or after the Note was created when none has been. A Revert always keeps
   * one.
   * undefined when there's no such Note.
   */
  save(id: number, content: NoteText, baseRevision: number, options?: SaveOptions): SaveOutcome<Note> | undefined
  /** A Note's Versions, newest first. undefined when there's no such Note. */
  versions(id: number): VersionSummary[] | undefined
  /** One of a Note's Versions, with its Title and text. undefined when there's no such Note or Version. */
  version(id: number, versionId: number): Version | undefined
  /**
   * The Notes matching what someone typed (every word must start a word in the
   * Title, body or an Attachment's filename), in the notes list's order. Archived
   * notes are left out, unless `includeArchived`.
   */
  search(q: string, options?: ListOptions): SearchResult[]
  /**
   * Deletes a Note with its Attachments and its search row, then hands the
   * freed space back. Returns what the deleting Device shows next: the Latest
   * edited note among those that remain, or a new empty Note when none remain.
   * undefined (and no change) when there's no such Note.
   */
  delete(id: number): Note | undefined
  /**
   * Archives a Note, keeping its text and Attachments, and unpins it. Not an
   * edit: its revision and save time stay. Returns what the archiving Device
   * shows next: the Latest edited note, or a new empty Note when every Note is
   * archived.
   * undefined (and no change) when there's no such Note.
   */
  archive(id: number): Note | undefined
  /**
   * Makes an Archived note an ordinary Note again, back in its creation-date
   * place. Not an edit: its revision and save time stay. Returns the Note, for
   * the unarchiving Device to stay on. undefined when there's no such Note.
   */
  unarchive(id: number): Note | undefined
  /**
   * Pins a Note, to the top of the notes list. Not an edit: its revision and
   * save time stay. Returns the Note, for the pinning Device to stay on. An
   * Archived note can't be pinned: it comes back unchanged, as `archived`.
   * undefined when there's no such Note.
   */
  pin(id: number): { pinned: Note } | { archived: Note } | undefined
  /** Unpins a Note, back to its creation-date place. Not an edit, like pin. undefined when there's no such Note. */
  unpin(id: number): Note | undefined
  /** Every Note, Archived notes included, oldest first: what a Restore compares backed-up Notes with. */
  all(): Note[]
  /**
   * Adds a Note from a Backup, keeping its creation and save times: a Restore
   * isn't an edit. Synchronous, for a Restore's final transaction; returns the
   * new Note's id. An archived one is archived as of now, and a pinned one
   * pinned as of now, unless it's archived too: then it's only archived.
   */
  addRestored(note: RestoredNote): number
  /**
   * Deletes every Note but `keep`, Archived notes included, with its
   * Attachments and search row: how a Replace everything Restore clears out
   * the Notes there. Synchronous, for the Restore's final transaction; it
   * doesn't hand the freed space back, so the caller calls reclaimSpace once
   * that has committed. Returns how many it deleted.
   */
  deleteAllBut(keep: readonly number[]): number
  /**
   * Replaces a Note in place with one from a Backup (Replace if newer): same
   * id and creation time, the backed-up Title, text, save time, archived state
   * and pin (archived winning, as in addRestored), and its revision goes up so
   * a save from a Device that has it open is refused and merged with the
   * restored text. Only while the Note is
   * there and was last saved before the backed-up one; otherwise false, and no
   * change. The Title and text it replaces are kept as a Version, so a
   * Revert can bring them back. Its Attachments are the Attachment store's to replace.
   * Synchronous, for a Restore's final transaction.
   */
  replaceRestored(id: number, note: Omit<RestoredNote, 'createdAt'>): boolean
  /**
   * Thins out every Note's older Versions, Archived notes' included, now and
   * every THIN_EVERY_MS after, so a Note no one edits any more is thinned too
   * (keeping a Version thins only its own Note's). Returns a function that
   * stops it.
   */
  startThinning(): () => void
}

/** How often every Note's Versions are thinned. Thinning goes by the day, so hourly is plenty. */
export const THIN_EVERY_MS = 60 * 60_000


/** A Note as a Restore adds it. */
export interface RestoredNote extends NoteText {
  /** ISO 8601, UTC, kept exactly. */
  createdAt: string
  updatedAt: string
  archived: boolean
  /** Ignored when archived: an Archived note is never pinned. */
  pinned: boolean
}

/** Whether a Note is restored pinned: one both archived and pinned is unpinned, as Archive would leave it. */
const restoredPinned = ({ archived, pinned }: Pick<RestoredNote, 'archived' | 'pinned'>): boolean => pinned && !archived


interface NoteRow {
  id: number
  title: string | null
  body: string
  created_at: string
  updated_at: string
  revision: number
  /** When it was archived; null while it isn't. */
  archived_at: string | null
  /** When it was pinned; null while it isn't. */
  pinned_at: string | null
}

const toNote = (row: NoteRow): Note => ({
  id: row.id,
  title: row.title,
  body: row.body,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  revision: row.revision,
  archived: row.archived_at !== null,
  pinned: row.pinned_at !== null,
})

/**
 * Every Note, Archived notes included, oldest first, read on `db`: a Backup's
 * own snapshot connection, which the store (bound to the app's) can't use.
 */
export function readNotesForBackup(db: Db): Note[] {
  return db.prepare<[], NoteRow>('SELECT * FROM notes ORDER BY id').all().map(toNote)
}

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
  const insertNote = db.prepare<[string, string], NoteRow>(
    `INSERT INTO notes (title, body, created_at, updated_at) VALUES (NULL, '', ?, ?) RETURNING *`,
  )
  const insertRestored = db.prepare<[string | null, string, string, string, string | null, string | null], { id: number }>(
    `INSERT INTO notes (title, body, created_at, updated_at, archived_at, pinned_at, restored) VALUES (?, ?, ?, ?, ?, ?, 1) RETURNING id`,
  )
  // An archived Note that stays archived keeps when it was archived, and a
  // pinned one that stays pinned when it was pinned.
  const replaceWithRestored = db.prepare<[string | null, string, string, number, string, number, string, number, string]>(
    `UPDATE notes SET title = ?, body = ?, updated_at = ?, revision = revision + 1, restored = 1,
       archived_at = CASE WHEN ? THEN coalesce(archived_at, ?) ELSE NULL END,
       pinned_at = CASE WHEN ? THEN coalesce(pinned_at, ?) ELSE NULL END
     WHERE id = ? AND updated_at < ?`,
  )
  // Only while the Note is still at the revision the save started from.
  const updateNote = db.prepare<[string | null, string, string, number, number], NoteRow>(
    `UPDATE notes SET title = ?, body = ?, updated_at = ?, revision = revision + 1, restored = 0
     WHERE id = ? AND revision = ? RETURNING *`,
  )

  const selectSaveId = db.prepare<[string, number], { save_id: string }>(
    'SELECT save_id FROM save_ids WHERE save_id = ? AND note_id = ?',
  )
  const insertSaveId = db.prepare<[string, number]>('INSERT OR IGNORE INTO save_ids (save_id, note_id) VALUES (?, ?)')
  const versions = createVersions(db)

  // The Latest edited note: saved or created most recently (updated_at starts
  // as created_at), and never an Archived note. A Note whose save time came
  // from a Backup loses a tie with one saved here (migration 8).
  const LATEST_EDITED_FIRST = 'ORDER BY updated_at DESC, restored ASC, id DESC'
  const selectLatestEdited = db.prepare<[], NoteRow>(
    `SELECT * FROM notes WHERE archived_at IS NULL ${LATEST_EDITED_FIRST} LIMIT 1`,
  )
  const selectLatestEditedOther = db.prepare<[number], NoteRow>(
    `SELECT * FROM notes WHERE archived_at IS NULL AND id != ? ${LATEST_EDITED_FIRST} LIMIT 1`,
  )
  // Leaves updated_at and revision alone: archiving isn't an edit.
  const archiveNoteRow = db.prepare<[string, number]>(
    'UPDATE notes SET archived_at = ?, pinned_at = NULL WHERE id = ? AND archived_at IS NULL',
  )
  const unarchiveNoteRow = db.prepare<[number], NoteRow>('UPDATE notes SET archived_at = NULL WHERE id = ? RETURNING *')
  // Leaves updated_at and revision alone too: pinning isn't an edit either. A
  // Note pinned already keeps when it was pinned. An Archived note isn't pinned.
  const pinNoteRow = db.prepare<[string, number], NoteRow>(
    'UPDATE notes SET pinned_at = coalesce(pinned_at, ?) WHERE id = ? AND archived_at IS NULL RETURNING *',
  )
  const unpinNoteRow = db.prepare<[number], NoteRow>('UPDATE notes SET pinned_at = NULL WHERE id = ? RETURNING *')
  // Its Attachments, their chunks (and Image variants) go by ON DELETE CASCADE.
  const deleteNoteRow = db.prepare<[number]>('DELETE FROM notes WHERE id = ?')
  // A Restore's staged Attachments belong to no Note yet, so they stay.
  const deleteNoteRowsBut = db.prepare<[string], { id: number }>(
    'DELETE FROM notes WHERE id NOT IN (SELECT value FROM json_each(?)) RETURNING id',
  )

  // The head of the body is plenty for a one-line preview. The Note's
  // complete Attachments decide which of its tokens count.
  const selectListWhere = (where: string) =>
    db.prepare<
      [],
      {
        id: number
        title: string | null
        head: string
        created_at: string
        archived_at: string | null
        pinned_at: string | null
        attachment_ids: string | null
      }
    >(
      `SELECT id, title, substr(body, 1, 2000) AS head, created_at, archived_at, pinned_at,
         ${OWN_ATTACHMENT_IDS} AS attachment_ids
       FROM notes
       ${where}
       ORDER BY pinned_at IS NULL, created_at DESC, id DESC`,
    )
  const selectList = selectListWhere('WHERE archived_at IS NULL')
  const selectListWithArchived = selectListWhere('')

  const list = ({ includeArchived = false }: ListOptions = {}): NoteSummary[] =>
    (includeArchived ? selectListWithArchived : selectList).all().map((row) => ({
      id: row.id,
      title: row.title,
      preview: previewOf(row.head, ownAttachmentIds(row.attachment_ids)),
      createdAt: row.created_at,
      archived: row.archived_at !== null,
      pinned: row.pinned_at !== null,
    }))

  const create = db.transaction((): Note => {
    const stamp = now().toISOString()
    const created = insertNote.get(stamp, stamp)!
    searchIndex.reindex(created.id)
    return toNote(created)
  })

  // A save keeps what it replaces after an idle gap, or during a long editing
  // session, counted from when a Version was last due, kept or not. A Note
  // none has been due for yet counts its session from its creation.
  const dueForVersion = (before: NoteRow, at: Date): boolean =>
    at.getTime() - Date.parse(before.updated_at) >= IDLE_GAP_MS ||
    at.getTime() - Date.parse(versions.lastDueAt(before.id) ?? before.created_at) >= LONG_SESSION_MS

  // The Note, its search row and any Version kept change together, or not at all.
  const save = db.transaction(
    (
      id: number,
      { title, body }: NoteText,
      baseRevision: number,
      { saveId, revert }: SaveOptions = {},
    ): SaveOutcome<Note> | undefined => {
      // Sent again: it went through the first time.
      if (saveId !== undefined && selectSaveId.get(saveId, id)) {
        const current = selectNote.get(id)
        return current && { saved: toNote(current) }
      }
      const before = selectNote.get(id)
      if (!before) return undefined
      // A stale save changes nothing, so it keeps no Version either.
      if (before.revision !== baseRevision) return { stale: toNote(before) }
      const stamp = now()
      // A Revert keeps what it replaces whatever the time, so nothing is lost (ADR 0006).
      if (revert || dueForVersion(before, stamp)) versions.keep(id, before, stamp)
      const row = updateNote.get(normaliseTitle(title), body, stamp.toISOString(), id, baseRevision)!
      if (saveId !== undefined) insertSaveId.run(saveId, id)
      searchIndex.reindex(id)
      return { saved: toNote(row) }
    },
  )

  const latestEdited = db.transaction((): Note => {
    const row = selectLatestEdited.get()
    return row ? toNote(row) : create()
  })

  const remove = db.transaction((id: number): Note | undefined => {
    if (!selectNote.get(id)) return undefined
    const fallback = selectLatestEditedOther.get(id)
    const after = fallback ? toNote(fallback) : create()
    deleteNoteRow.run(id)
    searchIndex.remove(id)
    return after
  })

  const archive = db.transaction((id: number): Note | undefined => {
    if (!selectNote.get(id)) return undefined
    archiveNoteRow.run(now().toISOString(), id)
    // Picked once it's archived, so never this Note.
    return latestEdited()
  })

  // The Note and its search row are added together.
  const addRestored = db.transaction(({ title, body, createdAt, updatedAt, archived, pinned }: RestoredNote): number => {
    const stamp = now().toISOString()
    const { id } = insertRestored.get(normaliseTitle(title), body, createdAt, updatedAt, archived ? stamp : null, restoredPinned({ archived, pinned }) ? stamp : null)!
    searchIndex.reindex(id)
    return id
  })

  // The Notes and their search rows go together.
  const deleteAllBut = db.transaction((keep: readonly number[]): number => {
    const deleted = deleteNoteRowsBut.all(JSON.stringify(keep))
    for (const { id } of deleted) searchIndex.remove(id)
    return deleted.length
  })

  // The Note, its search row and the Version of what it replaces change
  // together, and with the rest of the Restore.
  const replaceRestored = db.transaction(
    (id: number, { title, body, updatedAt, archived, pinned }: Omit<RestoredNote, 'createdAt'>): boolean => {
      const before = selectNote.get(id)
      const stamp = now()
      const at = stamp.toISOString()
      const { changes } = replaceWithRestored.run(normaliseTitle(title), body, updatedAt, archived ? 1 : 0, at, restoredPinned({ archived, pinned }) ? 1 : 0, at, id, updatedAt)
      if (changes === 0) return false
      // Always, so a Revert can bring back what the Restore overwrote (ADR 0006).
      versions.keep(id, before!, stamp)
      searchIndex.reindex(id)
      return true
    },
  )

  return {
    all: () => readNotesForBackup(db),
    deleteAllBut: (keep) => deleteAllBut(keep),
    replaceRestored: (id, note) => replaceRestored(id, note),
    addRestored: (note) => addRestored(note),
    latestEdited: () => latestEdited(),
    create: () => create(),
    list: (options) => list(options),
    get(id) {
      const row = selectNote.get(id)
      return row && toNote(row)
    },
    save: (id, content, baseRevision, options) => save(id, content, baseRevision, options),
    versions: (id) => (selectNote.get(id) ? versions.list(id) : undefined),
    version: (id, versionId) => versions.get(id, versionId),
    startThinning() {
      const thin = db.transaction(() => versions.thinAll(now()))
      thin()
      const timer = setInterval(thin, THIN_EVERY_MS)
      timer.unref()
      return () => clearInterval(timer)
    },
    delete(id) {
      const after = remove(id)
      // Freed pages go back to the filesystem, after the transaction has committed.
      if (after) reclaimSpace(db)
      return after
    },
    archive: (id) => archive(id),
    unarchive(id) {
      const row = unarchiveNoteRow.get(id)
      return row && toNote(row)
    },
    pin(id) {
      const row = pinNoteRow.get(now().toISOString(), id)
      if (row) return { pinned: toNote(row) }
      const archived = selectNote.get(id)
      return archived && { archived: toNote(archived) }
    },
    unpin(id) {
      const row = unpinNoteRow.get(id)
      return row && toNote(row)
    },
    search(q, options) {
      // In the list's order, Pinned notes first. The list is a household's worth of rows.
      const hits = new Map(searchIndex.search(q).map((hit) => [hit.id, hit.snippet]))
      return list(options).flatMap((n) => {
        const snippet = hits.get(n.id)
        return snippet ? [{ ...n, snippet }] : []
      })
    },
  }
}
