// The Backup file format (ADR 0004): a zip of `notes.json` plus each
// Attachment's bytes as its own stored entry, `attachments/<id>`.
//
// This module is the one definition of every format version. A version, once
// released, is never edited: changing the format means a new version here,
// with a reader for it, while Restore keeps reading every older one.
import type { AttachmentKind } from '@fridge-notes/shared'

/** The zip entry that holds the Notes. */
export const NOTES_ENTRY = 'notes.json'

/** The format version this app writes. */
export const CURRENT_VERSION = 2

/** The zip entry holding the bytes of the Attachment `id` refers to. */
export const attachmentEntry = (id: number): string => `attachments/${id}`

/** notes.json at format version 1. */
export interface BackupV1 {
  version: 1
  /** When the Backup was written: ISO 8601, UTC. */
  createdAt: string
  /** Every Note, Archived notes included, oldest first. */
  notes: BackupNoteV1[]
}

export interface BackupNoteV1 {
  /** null when untitled. */
  title: string | null
  body: string
  /** ISO 8601, UTC, exactly as stored. */
  createdAt: string
  /** When it was last saved: ISO 8601, UTC, exactly as stored. */
  updatedAt: string
  archived: boolean
  /** Its complete Attachments, oldest first. */
  attachments: BackupAttachmentV1[]
}

export interface BackupAttachmentV1 {
  /**
   * The Attachment's id in the app that wrote the Backup. Its bytes are the
   * entry `attachmentEntry(id)`, and `[[attachment:<id>]]` tokens in the
   * Note's body refer to it (ADR 0003), so Restore rewrites them to new ids.
   */
  id: number
  kind: AttachmentKind
  filename: string
  mimeType: string
  /** Bytes. */
  size: number
  /** An Image's upright pixel size; null when unknown, and always null for a File. */
  width: number | null
  height: number | null
}

/** notes.json at format version 2 (#78): version 1, with whether each Note is pinned. */
export interface BackupV2 {
  version: 2
  /** When the Backup was written: ISO 8601, UTC. */
  createdAt: string
  /** Every Note, Archived notes included, oldest first. */
  notes: BackupNoteV2[]
}

export interface BackupNoteV2 extends BackupNoteV1 {
  /**
   * Whether it's a Pinned note. A Note written as both archived and pinned
   * (by hand, or by a later app) is restored archived and unpinned.
   */
  pinned: boolean
}

/** The current format version's shape, which readNotesJson turns every version into. */
export type Backup = BackupV2
export type BackupNote = BackupNoteV2

/** A Restore was refused before it changed anything: the file isn't a Backup this app can read. */
export class BackupRefusedError extends Error {
  override name = 'BackupRefusedError'
  readonly statusCode = 400
}

export const NOT_A_BACKUP = 'This file isn’t a backup made by fridge-notes, or it’s damaged'
export const NEWER_BACKUP =
  'This backup was made by a newer version of fridge-notes: update this server to restore it'

/** A refusal because the file isn't a Backup, or is a damaged one, saying `why`. */
export const notABackup = (why: string) => new BackupRefusedError(`${NOT_A_BACKUP} (${why})`)

/**
 * Reads notes.json, at any format version up to CURRENT_VERSION, as the
 * current version's shape. Throws BackupRefusedError for anything else.
 */
export function readNotesJson(text: string): Backup {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw notABackup('notes.json isn’t JSON')
  }
  const version = isObject(json) ? json.version : undefined
  if (typeof version === 'number' && Number.isInteger(version) && version > CURRENT_VERSION) {
    throw new BackupRefusedError(NEWER_BACKUP)
  }
  const reader = typeof version === 'number' ? readers[version] : undefined
  if (!reader) throw notABackup('notes.json has no format version this app knows')
  return reader(json)
}

/** One reader per format version, each turning that version into the current shape. Never edit a released one. */
const readers: Record<number, (json: unknown) => Backup> = {
  1: (json) => {
    if (!hasV1Fields(json)) throw notABackup('notes.json isn’t in the shape of format version 1')
    // Version 1 didn't record pins: its Notes come back unpinned.
    return { version: 2, createdAt: json.createdAt, notes: json.notes.map((n) => ({ ...n, pinned: false })) }
  },
  2: (json) => {
    if (!hasV2Fields(json)) throw notABackup('notes.json isn’t in the shape of format version 2')
    return { ...json, version: 2 }
  },
}

/** notes.json has every field version 1 has, each of the right type. Its version number isn't checked: version 2 has them too. */
const hasV1Fields = (json: unknown): json is Omit<BackupV1, 'version'> =>
  isObject(json) &&
  typeof json.createdAt === 'string' &&
  Array.isArray(json.notes) &&
  json.notes.every(
    (n) =>
      isObject(n) &&
      (n.title === null || typeof n.title === 'string') &&
      typeof n.body === 'string' &&
      typeof n.createdAt === 'string' &&
      typeof n.updatedAt === 'string' &&
      typeof n.archived === 'boolean' &&
      Array.isArray(n.attachments) &&
      n.attachments.every(
        (a) =>
          isObject(a) &&
          Number.isInteger(a.id) &&
          (a.kind === 'image' || a.kind === 'file') &&
          typeof a.filename === 'string' &&
          typeof a.mimeType === 'string' &&
          Number.isInteger(a.size) &&
          (a.width === null || Number.isInteger(a.width)) &&
          (a.height === null || Number.isInteger(a.height)),
      ),
  )

/** notes.json has every field version 2 has: version 1's, and each Note's pin. */
const hasV2Fields = (json: unknown): json is Omit<BackupV2, 'version'> =>
  hasV1Fields(json) && json.notes.every((n) => 'pinned' in n && typeof n.pinned === 'boolean')

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The `fridge-notes-YYYY-MM-DD.zip` a Backup downloads as. */
export const backupFilename = (date: string): string => `fridge-notes-${date}.zip`
