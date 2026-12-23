// The search index (#25): one FTS5 row per Note, rowid = the Note's id, holding
// its Title, its body with its own Attachment tokens taken out (ADR 0003) and
// the filenames of all its complete Attachments, referenced or not.
//
// The app writes it, never SQL triggers: callers rewrite a Note's row in the
// same transaction as the change that made it stale (a save, an Attachment
// completing, a Note being created or deleted). It never touches `notes`, so
// it can't change a Note's revision.
import { stripTokens } from '@fridge-notes/shared'
import type { Db } from '../db/database.js'

export interface SearchIndex {
  /**
   * Rewrites a Note's row from its current Title, body and complete
   * Attachments. Call it inside the transaction that changed any of them.
   */
  reindex(noteId: number): void
  /** Removes a Note's row. Call it inside the Note's delete transaction. */
  remove(noteId: number): void
  /** The Notes matching `q`, newest created first, each with why it matched. */
  search(q: string): SearchHit[]
}

export interface SearchHit {
  /** The Note's id. */
  id: number
  snippet: SnippetPart[]
}

/** A run of a snippet's text; `match` when it's a word that matched. */
export interface SnippetPart {
  text: string
  match?: true
}

/** How many words a snippet shows, at most. */
const SNIPPET_TOKENS = 10
const START = '\u0002'
const END = '\u0003'

/** Splits FTS5's marked-up text into parts, all on one line. */
function parts(marked: string): SnippetPart[] {
  const out: SnippetPart[] = []
  const oneLine = marked.replace(/\s+/g, ' ').trim()
  for (const [i, piece] of oneLine.split(new RegExp(`[${START}${END}]`)).entries()) {
    if (piece) out.push(i % 2 ? { text: piece, match: true } : { text: piece })
  }
  return out
}

/**
 * Why a Note matched: a line of its body, else of its Title, else the
 * filename that matched when only a filename did.
 */
function snippetOf(row: { body: string; title: string; filenames: string }): SnippetPart[] {
  if (row.body.includes(START)) return parts(row.body)
  if (row.title.includes(START)) return parts(row.title)
  const filename = row.filenames.split('\n').find((name) => name.includes(START))
  return filename ? parts(filename) : []
}

interface Source {
  id: number
  title: string | null
  body: string
  /** Comma-separated ids of its complete Attachments. */
  attachment_ids: string | null
  /** Its complete Attachments' filenames, one per line. */
  filenames: string | null
}

const SOURCE = `
  SELECT id, title, body,
    (SELECT group_concat(id) FROM attachments WHERE note_id = notes.id AND status = 'complete') AS attachment_ids,
    (SELECT group_concat(filename, char(10)) FROM
       (SELECT filename FROM attachments WHERE note_id = notes.id AND status = 'complete' ORDER BY id)) AS filenames
  FROM notes`

function rowFrom(source: Source): [string, string, string] {
  const own = new Set(source.attachment_ids?.split(',').map(Number))
  return [source.title ?? '', stripTokens(source.body, (id) => own.has(id)), source.filenames ?? '']
}

/**
 * Rewrites every Note's row from scratch. For migrations: the one that adds
 * the index calls it, and so can any later one that changes what's indexed.
 */
export function rebuildSearchIndex(db: Db): void {
  db.exec('DELETE FROM note_search')
  const insert = db.prepare<[number, string, string, string]>(
    'INSERT INTO note_search (rowid, title, body, filenames) VALUES (?, ?, ?, ?)',
  )
  const sources = db.prepare<[], Source>(SOURCE).all()
  for (const source of sources) insert.run(source.id, ...rowFrom(source))
}

/**
 * The FTS5 query for what someone typed: every word must match the start of
 * a word (`mil egg` → `"mil"* "egg"*`). Words are quoted, so FTS5's own syntax
 * is never interpreted. undefined when nothing typed can be searched for.
 */
export function ftsQuery(q: string): string | undefined {
  const words = q.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w))
  if (words.length === 0) return undefined
  return words.map((w) => `"${w.replaceAll('"', '""')}"*`).join(' ')
}

export function createSearchIndex(db: Db): SearchIndex {
  const selectSource = db.prepare<[number], Source>(`${SOURCE} WHERE notes.id = ?`)
  const deleteRow = db.prepare<[number]>('DELETE FROM note_search WHERE rowid = ?')
  const insertRow = db.prepare<[number, string, string, string]>(
    'INSERT INTO note_search (rowid, title, body, filenames) VALUES (?, ?, ?, ?)',
  )
  // Matches are marked with control characters, which plain-text Notes never
  // hold, and split out in JS. Auxiliary functions only work on the FTS table
  // itself, so the join with notes (for the order) is outside.
  const matching = db.prepare<[string], { id: number; body: string; title: string; filenames: string }>(
    `SELECT hit.* FROM (
       SELECT rowid AS id,
         snippet(note_search, 1, char(2), char(3), '…', ${SNIPPET_TOKENS}) AS body,
         snippet(note_search, 0, char(2), char(3), '…', ${SNIPPET_TOKENS}) AS title,
         highlight(note_search, 2, char(2), char(3)) AS filenames
       FROM note_search WHERE note_search MATCH ?
     ) AS hit JOIN notes ON notes.id = hit.id
     ORDER BY notes.created_at DESC, notes.id DESC`,
  )

  return {
    reindex(noteId) {
      deleteRow.run(noteId)
      const source = selectSource.get(noteId)
      if (source) insertRow.run(noteId, ...rowFrom(source))
    },
    remove(noteId) {
      deleteRow.run(noteId)
    },
    search(q) {
      const query = ftsQuery(q)
      if (query === undefined) return []
      return matching.all(query).map((row) => ({ id: row.id, snippet: snippetOf(row) }))
    },
  }
}
