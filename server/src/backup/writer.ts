// Writing a Backup (#54): every Note and complete Attachment, read from one
// database snapshot and streamed out as a zip in the current format.
//
// The snapshot is a read transaction on a connection of its own. The app's
// connection can't hold one across the awaits of a long download (it would
// take other requests' writes into it), so this one is opened per Backup and
// closed as soon as the zip ends, fails or the client goes away. While it's
// open the WAL can't be checkpointed past it, which is why it's closed promptly.
//
// The rows are read through functions of the notes and Attachment stores
// that take this connection, since the stores themselves are bound to the
// app's.
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import yazl from 'yazl'
import { chunkReaderForBackup, readAttachmentsForBackup, type BackedUpAttachment } from '../attachments/store.js'
import { DB_FILENAME } from '../db/database.js'
import { readNotesForBackup, type Note } from '../notes/store.js'
import { attachmentEntry, CURRENT_VERSION, NOTES_ENTRY, type BackupAttachmentV1, type BackupNoteV1, type BackupV1 } from './format.js'

/**
 * Starts a Backup of the database in `dataDir` and returns the zip as a
 * stream. The snapshot is taken before this returns, so a save made after it
 * is never in the Backup, and one made before it always is. Attachment bytes
 * are read one chunk at a time as the stream is consumed.
 */
export function writeBackup(dataDir: string, now: () => Date = () => new Date()): NodeJS.ReadableStream {
  const db = new Database(join(dataDir, DB_FILENAME), { readonly: true, fileMustExist: true })
  let released = false
  const entries: Readable[] = []
  const release = () => {
    if (released) return
    released = true
    for (const entry of entries) entry.destroy()
    try {
      if (db.inTransaction) db.exec('COMMIT')
    } finally {
      db.close()
    }
  }

  let zip: yazl.ZipFile
  try {
    db.pragma('busy_timeout = 5000')
    // The first read after BEGIN pins the snapshot every later read sees.
    db.exec('BEGIN')
    const notes = readNotesForBackup(db)
    const attachments = readAttachmentsForBackup(db)
    const readChunk = chunkReaderForBackup(db)

    const backup: BackupV1 = { version: CURRENT_VERSION, createdAt: now().toISOString(), notes: toBackupNotes(notes, attachments) }

    zip = new yazl.ZipFile()
    zip.addBuffer(Buffer.from(JSON.stringify(backup, null, 2)), NOTES_ENTRY)
    for (const attachment of attachments) {
      async function* bytes() {
        for (let seq = 0; ; seq++) {
          if (released) return
          const chunk = readChunk(attachment.id, seq)
          if (!chunk) return
          yield chunk
        }
      }
      const entry = Readable.from(bytes(), { objectMode: false })
      entries.push(entry)
      // Stored, not compressed: Attachments are mostly photos and PDFs, which don't shrink.
      zip.addReadStream(entry, attachmentEntry(attachment.id), { compress: false, size: attachment.size })
    }
    zip.end()
  } catch (err) {
    release()
    throw err
  }

  const out = zip.outputStream
  out.once('end', release)
  out.once('close', release)
  out.once('error', release)
  return out
}

function toBackupNotes(notes: Note[], attachments: BackedUpAttachment[]): BackupNoteV1[] {
  const byNote = new Map<number, BackupAttachmentV1[]>()
  for (const a of attachments) {
    const list = byNote.get(a.noteId) ?? []
    // Field by field: format version 1 is fixed, whatever the store adds later.
    list.push({ id: a.id, kind: a.kind, filename: a.filename, mimeType: a.mimeType, size: a.size, width: a.width, height: a.height })
    byNote.set(a.noteId, list)
  }
  return notes.map((n) => ({
    title: n.title,
    body: n.body,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    archived: n.archived,
    attachments: byNote.get(n.id) ?? [],
  }))
}