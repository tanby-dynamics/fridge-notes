// The HTTP API's wire types: the JSON shapes the server sends and the web
// client reads. Both sides import them from here, so neither restates the other.
import type { AttachmentKind, NoteText } from './note-text.js'

/** A complete Attachment of a Note. An upload in progress isn't one yet. */
export interface Attachment {
  id: number
  noteId: number
  kind: AttachmentKind
  filename: string
  /** As the client sent it. */
  mimeType: string
  /** Bytes. */
  size: number
  /** ISO 8601, UTC. */
  createdAt: string
  /**
   * An Image's upright pixel size, as the server read it at upload; null when
   * it couldn't (a HEIC, a corrupt file) and always null for a File. The
   * display variant has the same aspect ratio, so these reserve its space.
   */
  width: number | null
  height: number | null
  /** Whether the display URL serves a display variant (WebP, at most 1600 px wide) rather than the original. */
  hasVariant: boolean
}

/** One row of the notes list. */
export interface NoteSummary {
  id: number
  title: string | null
  /** One line of the body's text; empty when there's none. */
  preview: string
  /** ISO 8601, UTC. */
  createdAt: string
  /** Whether it's an Archived note. The list and search leave those out unless asked with archived=include. */
  archived: boolean
  /** Whether it's a Pinned note. The list and search put those first. */
  pinned: boolean
}

/** Which Notes the notes list and search take in. */
export interface ListOptions {
  /** Take in the Archived notes too ("Show archived notes"). */
  includeArchived?: boolean
}

/** The `archived` query value that asks the notes list and search for Archived notes too. */
export const INCLUDE_ARCHIVED = 'include'

/** A run of a snippet's text; `match` when it's a word that matched. */
export interface SnippetPart {
  text: string
  match?: true
}

/** A row of the notes list that matched a search. */
export interface SearchResult extends NoteSummary {
  /** Why it matched: a line of the body or Title, or the matching filename, with the matching words marked. */
  snippet: SnippetPart[]
}

/**
 * Where a Backup downloads from. `?date=YYYY-MM-DD` names the zip for the
 * Device's calendar day; without it the server's UTC day is used.
 */
export const BACKUP_PATH = '/api/backup'

/**
 * Where a Restore is sent: POST the Backup's zip as the raw body
 * (Content-Type application/zip), with `?mode=` one of RESTORE_MODES.
 * It answers with a RestoreSummary.
 */
export const RESTORE_PATH = '/api/restore'

/**
 * What a Restore does with the backed-up Notes. Keep existing adds every one
 * that isn't a Duplicate and skips the rest. Replace if newer also replaces an
 * existing Note in place with its Duplicate when that was saved more
 * recently. Keep both adds every one of them alongside the Notes already
 * there, Duplicates included. Replace everything deletes every Note there,
 * Archived notes included, and adds every backed-up one in their place.
 */
export const RESTORE_MODES = ['keep-existing', 'replace-if-newer', 'keep-both', 'replace-everything'] as const
export type RestoreMode = (typeof RESTORE_MODES)[number]

/** What each mode means beyond its own matching rules, for the server and the web alike. */
export const RESTORE_MODE_RULES: Record<RestoreMode, { deletesEverything: boolean }> = {
  'keep-existing': { deletesEverything: false },
  'replace-if-newer': { deletesEverything: false },
  'keep-both': { deletesEverything: false },
  /** Every Note there goes, Archived notes included, so it's confirmed first and the Current note goes too. */
  'replace-everything': { deletesEverything: true },
}

/** The mode the Restore section starts with. */
export const DEFAULT_RESTORE_MODE: RestoreMode = 'keep-existing'

/** How many backed-up Notes a Restore added, replaced existing Notes with, and skipped. */
export interface RestoreSummary {
  added: number
  replaced: number
  skipped: number
}

/**
 * What a save sends: PUT /api/notes/:id (ADR 0005). `baseRevision` is the
 * revision of the text it started from; one the Note has moved on from is
 * refused. `saveId` names it, so it can be sent again without being saved
 * twice: one the server has been through already is answered as saved.
 */
export interface SaveRequest extends NoteText {
  baseRevision: number
  saveId?: string
  /**
   * It's a Revert (ADR 0006): a Version's Title and text, saved as any other
   * save is, but what it replaces is always kept as a Version.
   */
  revert?: boolean
}

/**
 * One of a Note's Versions (ADR 0006), as Previous versions lists it:
 * GET /api/notes/:id/versions answers with them newest first.
 */
export interface VersionSummary {
  id: number
  /** When it was kept. ISO 8601, UTC. */
  keptAt: string
}

/** A Version with its Title and text: GET /api/notes/:id/versions/:versionId. */
export interface Version extends VersionSummary, NoteText {}

/**
 * What a save comes back with (ADR 0005): the Note as saved, or, when the
 * Note had moved on since the save's base revision, the Note as it is now,
 * for the Device to merge with. The server's Note and the client's differ in
 * what comes with them, so each names its own.
 */
export type SaveOutcome<N> = { saved: N } | { stale: N }
