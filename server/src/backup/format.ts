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
export const CURRENT_VERSION = 1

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

/** The `fridge-notes-YYYY-MM-DD.zip` a Backup downloads as. */
export const backupFilename = (date: string): string => `fridge-notes-${date}.zip`
