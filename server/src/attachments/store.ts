// Attachment store: the one module that reads and writes Attachments and their
// bytes (ADR 0001). Bytes stream in and out as fixed 1 MiB chunk rows, so a
// transfer holds about one chunk in memory whatever the file's size.
//
// A row is an Attachment only once it's complete. While bytes are arriving it
// is 'uploading', and nothing outside this module ever sees it.
//
// A Restore stages its Attachments (#55): their rows are 'uploading' with no
// Note (migration 7), because the Notes are only added in the Restore's final
// transaction, which completes the rows too. The abandoned-upload sweep goes
// by age, and a big Restore can stage for over an hour, so the sweep skips the
// rows of every Staging this process holds open. That hold lives only in
// memory: after a crash nothing holds them, and the sweep deletes them once
// they're an hour old, as it does any other abandoned upload.
import type { Attachment, AttachmentKind } from '@fridge-notes/shared'
import type { FastifyBaseLogger } from 'fastify'
import { isDiskFull, reclaimSpace, type Db } from '../db/database.js'
import { DISPLAY_MIME_TYPE, prepareImage, type PreparedImage } from '../images/variants.js'
import { createSearchIndex, type SearchIndex } from '../search/index.js'
import { createSerialQueue } from '../serial-queue.js'

export const CHUNK_SIZE = 1024 * 1024

/** Bytes to serve: an Attachment's original, or what its display URL shows. */
export interface Servable {
  mimeType: string
  filename: string
  size: number
  read(range?: ByteRange): AsyncGenerator<Buffer>
}

export interface NewAttachment {
  noteId: number
  kind: AttachmentKind
  filename: string
  mimeType: string
}

/** A byte range, both ends inclusive, within the Attachment's size. */
export interface ByteRange {
  start: number
  end: number
}

export interface AttachmentStore {
  /**
   * Streams `bytes` in and resolves with the complete Attachment, or undefined
   * when there's no such Note. If anything goes wrong (the stream throws, the
   * disk fills up) the partial upload is deleted before the error is rethrown.
   * It rejects with NoteDeletedError when the Note is deleted while the bytes
   * arrive, NoteReplacedError when a Restore replaces the Note, and
   * UploadAbandonedError when the sweep takes it.
   */
  upload(attachment: NewAttachment, bytes: AsyncIterable<Buffer>): Promise<Attachment | undefined>
  /** A complete Attachment; undefined while it's uploading or when there's none. */
  get(id: number): Attachment | undefined
  /** A Note's complete Attachments, oldest first. */
  list(noteId: number): Attachment[]
  /** The bytes of a complete Attachment (all of them, or a range), read one chunk at a time. */
  read(id: number, range?: ByteRange): AsyncGenerator<Buffer>
  /** What a complete Attachment's own URL serves: the original, byte for byte. */
  original(id: number): Servable | undefined
  /**
   * What a complete Attachment's display URL serves: an Image's display
   * variant, or the original when it has none.
   */
  display(id: number): Servable | undefined
  /**
   * Deletes uploads still in progress more than an hour after they started,
   * now and every 15 minutes, and gives their space back. Returns a function
   * that stops it.
   */
  startSweeping(): () => void
  /** Starts staging Attachments whose Notes don't exist yet, for a Restore. Close it when done. */
  startStaging(): Staging
  /**
   * Deletes a Note's Attachments, with their bytes, and reindexes the Note: a
   * Restore replacing it in place (#57), so its Attachments become exactly the
   * backed-up ones. An upload to it still arriving goes too, and fails with
   * NoteReplacedError. Synchronous, for the Restore's final transaction; give
   * the space back after it commits. Returns how many went.
   */
  deleteAllOf(noteId: number): number
}

/** What an Attachment is before it has a Note. */
export type StagedAttachment = Omit<NewAttachment, 'noteId'>

/**
 * Attachments written before their Notes exist (a Restore's). Each staged row
 * is 'uploading' with no Note, so nothing outside this module sees it, and
 * the sweep leaves it alone for as long as this Staging is open. A crash ends
 * that: the next process's sweep deletes the rows once they're an hour old.
 */
export interface Staging {
  /**
   * Streams `bytes` in as a staged row, making an Image's display variant
   * too, and resolves with its id: the id it keeps as an Attachment. If
   * anything goes wrong the row is deleted before the error is rethrown.
   */
  stage(attachment: StagedAttachment, bytes: AsyncIterable<Buffer>): Promise<number>
  /**
   * Makes a staged row a complete Attachment of `noteId` and reindexes the
   * Note. Synchronous: call it inside the transaction that adds the Note.
   * Throws StagedAttachmentLostError, so that transaction rolls back, when
   * the row has gone.
   */
  complete(id: number, noteId: number): void
  /** Deletes every row still staged (none, after complete), and lets the sweep see this Staging's rows again. */
  close(): void
}

/** A staged Attachment was deleted before it could be completed. */
export class StagedAttachmentLostError extends Error {
  override name = 'StagedAttachmentLostError'
  constructor(readonly attachmentId: number) {
    super(`staged attachment ${attachmentId} was deleted before it could be completed`)
  }
}

/** The upload was swept (abandoned for over an hour) before it finished. */
export class UploadAbandonedError extends Error {
  override name = 'UploadAbandonedError'
  readonly statusCode = 410
  constructor() {
    super('the upload took over an hour and was abandoned')
  }
}

/** The upload's Note was deleted while its bytes were arriving, taking the upload with it. */
export class NoteDeletedError extends Error {
  override name = 'NoteDeletedError'
  readonly statusCode = 404
  constructor() {
    super('the note was deleted while this file was uploading')
  }
}

/** A Restore replaced the upload's Note in place while its bytes were arriving, taking the upload with it (#57). */
export class NoteReplacedError extends Error {
  override name = 'NoteReplacedError'
  readonly statusCode = 409
  constructor() {
    super('the note was replaced by a restore while this file was uploading')
  }
}

/** An upload still 'uploading' this long after it started is abandoned. */
export const ABANDONED_AFTER_MS = 60 * 60_000
export const SWEEP_EVERY_MS = 15 * 60_000

interface AttachmentRow {
  id: number
  note_id: number
  kind: AttachmentKind
  filename: string
  mime_type: string
  size: number
  created_at: string
  width: number | null
  height: number | null
  variant_size: number | null
}

const toAttachment = (row: AttachmentRow): Attachment => ({
  id: row.id,
  noteId: row.note_id,
  kind: row.kind,
  filename: row.filename,
  mimeType: row.mime_type,
  size: row.size,
  createdAt: row.created_at,
  width: row.width,
  height: row.height,
  hasVariant: row.variant_size !== null,
})

const COLUMNS = `a.id, a.note_id, a.kind, a.filename, a.mime_type, a.size, a.created_at, a.width, a.height,
  v.size AS variant_size`
const FROM = 'attachments a LEFT JOIN display_variants v ON v.attachment_id = a.id'

/** The variant's filename: the original's, as .webp. */
const variantFilename = (filename: string) => `${filename.replace(/\.[^./\\]*$/, '') || 'image'}.webp`

/** What a Backup records of a complete Attachment. */
export interface BackedUpAttachment {
  id: number
  noteId: number
  kind: AttachmentKind
  filename: string
  mimeType: string
  size: number
  width: number | null
  height: number | null
}

/**
 * Every complete Attachment, by Note then oldest first, read on `db`: a
 * Backup's own snapshot connection, which the store (bound to the app's) can't use.
 */
export function readAttachmentsForBackup(db: Db): BackedUpAttachment[] {
  return db
    .prepare<[], BackedUpAttachment>(
      `SELECT id, note_id AS noteId, kind, filename, mime_type AS mimeType, size, width, height FROM attachments
       WHERE status = 'complete' ORDER BY note_id, id`,
    )
    .all()
}

/**
 * Reads an Attachment's chunk `seq` on `db` (a Backup's snapshot connection);
 * undefined past its last. One .get() per chunk, never .iterate(): an open
 * iterator would block the connection's other statements, and these reads
 * span awaits.
 */
export function chunkReaderForBackup(db: Db): (attachmentId: number, seq: number) => Buffer | undefined {
  const select = db
    .prepare<[number, number], Buffer>('SELECT data FROM attachment_chunks WHERE attachment_id = ? AND seq = ?')
    .pluck()
  return (attachmentId, seq) => select.get(attachmentId, seq)
}

export interface AttachmentStoreOptions {
  log: Pick<FastifyBaseLogger, 'info' | 'warn'>
  /** The clock. Only tests replace it. */
  now?: () => Date
  /** Reindexed when an upload completes, so its filename becomes searchable. */
  searchIndex?: SearchIndex
}

export function createAttachmentStore(
  db: Db,
  { log, now = () => new Date(), searchIndex = createSearchIndex(db) }: AttachmentStoreOptions,
): AttachmentStore {
  const noteExists = db.prepare<[number], 1>('SELECT 1 FROM notes WHERE id = ?').pluck()
  const insertAttachment = db.prepare<[number | null, AttachmentKind, string, string, string], { id: number }>(
    `INSERT INTO attachments (note_id, kind, filename, mime_type, created_at, status)
     VALUES (?, ?, ?, ?, ?, 'uploading') RETURNING id`,
  )
  const insertChunk = db.prepare<[number, number, Buffer]>(
    'INSERT INTO attachment_chunks (attachment_id, seq, data) VALUES (?, ?, ?)',
  )
  const complete = db.prepare<[number, number | null, number | null, number], { note_id: number }>(
    `UPDATE attachments SET size = ?, width = ?, height = ?, status = 'complete'
     WHERE id = ? AND status = 'uploading' RETURNING note_id`,
  )
  const insertVariant = db.prepare<[number, string, number]>(
    'INSERT INTO display_variants (attachment_id, mime_type, size) VALUES (?, ?, ?)',
  )
  const insertVariantChunk = db.prepare<[number, number, Buffer]>(
    'INSERT INTO display_variant_chunks (attachment_id, seq, data) VALUES (?, ?, ?)',
  )
  const selectVariantChunk = db
    .prepare<[number, number], Buffer>('SELECT data FROM display_variant_chunks WHERE attachment_id = ? AND seq = ?')
    .pluck()
  const deleteAttachment = db.prepare<[number]>('DELETE FROM attachments WHERE id = ?')
  const isUploading = db.prepare<[number], 1>("SELECT 1 FROM attachments WHERE id = ? AND status = 'uploading'").pluck()
  const recordStaged = db.prepare<[number, number | null, number | null, number]>(
    "UPDATE attachments SET size = ?, width = ?, height = ? WHERE id = ? AND status = 'uploading'",
  )
  const completeStaged = db.prepare<[number, number]>(
    "UPDATE attachments SET note_id = ?, status = 'complete' WHERE id = ? AND status = 'uploading' AND note_id IS NULL",
  )
  const deleteStaged = db.prepare<[number]>("DELETE FROM attachments WHERE id = ? AND status = 'uploading'")
  // Chunks and display variants go by ON DELETE CASCADE. Staged rows have no Note, so they stay.
  const deleteAllForNote = db.prepare<[number], { id: number; status: string }>(
    'DELETE FROM attachments WHERE note_id = ? RETURNING id, status',
  )
  // The ids are a JSON array: those of every open Staging's rows.
  const deleteAbandoned = db.prepare<[string, string]>(
    `DELETE FROM attachments WHERE status = 'uploading' AND created_at < ?
     AND id NOT IN (SELECT value FROM json_each(?))`,
  )
  const selectComplete = db.prepare<[number], AttachmentRow>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE a.id = ? AND a.status = 'complete'`,
  )
  const selectForNote = db.prepare<[number], AttachmentRow>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE a.note_id = ? AND a.status = 'complete' ORDER BY a.id`,
  )
  const selectVariant = db.prepare<[number], { mime_type: string; size: number }>(
    'SELECT mime_type, size FROM display_variants WHERE attachment_id = ?',
  )
  const selectChunk = db
    .prepare<[number, number], Buffer>('SELECT data FROM attachment_chunks WHERE attachment_id = ? AND seq = ?')
    .pluck()

  // Becoming an Attachment, an Image's size and variant being recorded and its
  // filename becoming searchable all happen together.
  const writeVariant = (id: number, image?: PreparedImage) => {
    const variant = image?.variant
    if (!variant) return
    insertVariant.run(id, DISPLAY_MIME_TYPE, variant.length)
    for (let seq = 0; seq * CHUNK_SIZE < variant.length; seq++) {
      insertVariantChunk.run(id, seq, variant.subarray(seq * CHUNK_SIZE, (seq + 1) * CHUNK_SIZE))
    }
  }

  const completeAndIndex = db.transaction((size: number, id: number, image?: PreparedImage) => {
    writeVariant(id, image)
    const done = complete.get(size, image?.width ?? null, image?.height ?? null, id)
    if (done) searchIndex.reindex(done.note_id)
    return done
  })

  // A staged row's size and variant are recorded while it's still staged, so
  // completing it later is one small UPDATE.
  const recordStagedImage = db.transaction((size: number, id: number, image?: PreparedImage) => {
    writeVariant(id, image)
    recordStaged.run(size, image?.width ?? null, image?.height ?? null, id)
  })

  // Variants are made one at a time: each holds a whole decoded Image in memory.
  const oneAtATime = createSerialQueue()

  // Uploads whose rows a Restore deleted when it replaced their Note, until each hears why.
  const replacedUploads = new Set<number>()

  /** Why an upload's row went while it was arriving: a Restore replaced its Note, its Note was deleted, or the sweep took it. */
  const cutOff = (id: number, noteId: number) => {
    if (replacedUploads.delete(id)) return new NoteReplacedError()
    return noteExists.get(noteId) ? new UploadAbandonedError() : new NoteDeletedError()
  }
  const isCutOff = (err: unknown) =>
    err instanceof UploadAbandonedError || err instanceof NoteDeletedError || err instanceof NoteReplacedError

  /**
   * Streams bytes into a row's 1 MiB chunks and returns the total size. One
   * INSERT per chunk, each its own short transaction: never one transaction
   * for the whole file (it can't span an await, and the WAL would grow to the
   * file's size).
   */
  async function writeChunks(id: number, bytes: AsyncIterable<Buffer>): Promise<number> {
    let seq = 0
    let size = 0
    let pending: Buffer[] = []
    let pendingBytes = 0
    const writeChunk = (chunk: Buffer) => {
      insertChunk.run(id, seq++, chunk)
      size += chunk.length
    }
    for await (const buf of bytes) {
      pending.push(buf)
      pendingBytes += buf.length
      while (pendingBytes >= CHUNK_SIZE) {
        const all = Buffer.concat(pending)
        writeChunk(all.subarray(0, CHUNK_SIZE))
        const rest = all.subarray(CHUNK_SIZE)
        pending = rest.length ? [rest] : []
        pendingBytes = rest.length
      }
    }
    if (pendingBytes > 0) writeChunk(Buffer.concat(pending))
    return size
  }

  /** Reads an Image's size and makes its display variant, from its chunks. */
  const prepare = (id: number, size: number) =>
    oneAtATime(() => prepareImage(size, () => readChunks(selectChunk, id, size)))

  /** After a write failed for a full disk: give the space straight back, so the next write can use it. */
  function diskFull(err: unknown, details: Record<string, unknown>, what: string) {
    if (!isDiskFull(err)) return
    reclaimSpace(db)
    log.warn(details, `the disk is full: ${what} failed and its chunks were deleted`)
  }

  // The ids of every open Staging's rows: the sweep leaves these alone.
  const held = new Set<number>()

  function startStaging(): Staging {
    const stagedIds = new Set<number>()
    return {
      async stage({ kind, filename, mimeType }, bytes) {
        const { id } = insertAttachment.get(null, kind, filename, mimeType, now().toISOString())!
        stagedIds.add(id)
        held.add(id)
        try {
          const size = await writeChunks(id, bytes)
          recordStagedImage(size, id, kind === 'image' ? await prepare(id, size) : undefined)
          return id
        } catch (err) {
          deleteStaged.run(id) // its chunks and any variant go with it
          stagedIds.delete(id)
          held.delete(id)
          diskFull(err, { attachmentId: id }, 'a Restore')
          throw err
        }
      },
      complete(id, noteId) {
        if (!stagedIds.has(id) || completeStaged.run(noteId, id).changes === 0) throw new StagedAttachmentLostError(id)
        searchIndex.reindex(noteId)
      },
      close() {
        let deleted = 0
        for (const id of stagedIds) {
          deleted += deleteStaged.run(id).changes
          held.delete(id)
        }
        stagedIds.clear()
        if (deleted > 0) reclaimSpace(db)
      },
    }
  }

  async function upload(attachment: NewAttachment, bytes: AsyncIterable<Buffer>) {
    if (!noteExists.get(attachment.noteId)) return undefined
    const { noteId, kind, filename, mimeType } = attachment
    const { id } = insertAttachment.get(noteId, kind, filename, mimeType, now().toISOString())!
    try {
      const size = await writeChunks(id, bytes)
      const image = kind === 'image' ? await prepare(id, size) : undefined
      if (!completeAndIndex(size, id, image)) throw cutOff(id, noteId)
      return toAttachment(selectComplete.get(id)!)
    } catch (err) {
      // Swept, or its Note deleted or replaced, while it was arriving: its row
      // (and so its next chunk's parent) is gone.
      if (!isUploading.get(id)) throw isCutOff(err) ? err : cutOff(id, noteId)
      deleteAttachment.run(id) // its chunks go with it
      diskFull(err, { attachmentId: id, noteId }, 'an upload')
      throw err
    }
  }

  async function* read(id: number, range?: ByteRange): AsyncGenerator<Buffer> {
    const row = selectComplete.get(id)
    if (row) yield* readChunks(selectChunk, id, row.size, range)
  }

  const originalOf = (row: AttachmentRow): Servable => ({
    mimeType: row.mime_type,
    filename: row.filename,
    size: row.size,
    read: (range) => readChunks(selectChunk, row.id, row.size, range),
  })

  /** Bytes from chunk rows (an original's or a variant's), one chunk at a time. */
  async function* readChunks(
    select: typeof selectChunk,
    id: number,
    size: number,
    range?: ByteRange,
  ): AsyncGenerator<Buffer> {
    if (size === 0) return
    const { start, end } = range ?? { start: 0, end: size - 1 }
    // One .get() per chunk, never .iterate(): an open iterator would block
    // every other statement on the connection for as long as the client reads.
    for (let seq = Math.floor(start / CHUNK_SIZE); seq <= Math.floor(end / CHUNK_SIZE); seq++) {
      const chunk = select.get(id, seq)
      if (!chunk) return // deleted while it was being read
      const from = seq * CHUNK_SIZE
      yield chunk.subarray(Math.max(0, start - from), Math.min(chunk.length, end - from + 1))
    }
  }

  return {
    upload,
    get(id) {
      const row = selectComplete.get(id)
      return row && toAttachment(row)
    },
    list: (noteId) => selectForNote.all(noteId).map(toAttachment),
    read,
    original(id) {
      const row = selectComplete.get(id)
      return row && originalOf(row)
    },
    display(id) {
      const row = selectComplete.get(id)
      if (!row) return undefined
      const variant = row.variant_size !== null && selectVariant.get(id)
      if (variant) {
        return {
          mimeType: variant.mime_type,
          filename: variantFilename(row.filename),
          size: variant.size,
          read: (range) => readChunks(selectVariantChunk, id, variant.size, range),
        }
      }
      return originalOf(row)
    },
    startSweeping() {
      sweep()
      const timer = setInterval(sweep, SWEEP_EVERY_MS)
      timer.unref()
      return () => clearInterval(timer)
    },
    startStaging,
    deleteAllOf(noteId) {
      const deleted = deleteAllForNote.all(noteId)
      for (const { id, status } of deleted) if (status === 'uploading') replacedUploads.add(id)
      if (deleted.length > 0) searchIndex.reindex(noteId)
      return deleted.length
    },
  }

  function sweep() {
    const cutoff = new Date(now().getTime() - ABANDONED_AFTER_MS).toISOString()
    const { changes } = deleteAbandoned.run(cutoff, JSON.stringify([...held]))
    if (changes > 0) {
      reclaimSpace(db)
      log.info({ deleted: changes }, 'swept abandoned uploads')
    }
  }
}
