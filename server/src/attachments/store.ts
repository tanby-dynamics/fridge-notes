// Attachment store: the one module that reads and writes Attachments and their
// bytes (ADR 0001). Bytes stream in and out as fixed 1 MiB chunk rows, so a
// transfer holds about one chunk in memory whatever the file's size.
//
// A row is an Attachment only once it's complete. While bytes are arriving it
// is 'uploading', and nothing outside this module ever sees it.
import type { AttachmentKind } from '@fridge-notes/shared'
import type { FastifyBaseLogger } from 'fastify'
import { isDiskFull, reclaimSpace, type Db } from '../db/database.js'
import { DISPLAY_MIME_TYPE, prepareImage, type PreparedImage } from '../images/variants.js'
import { createSearchIndex, type SearchIndex } from '../search/index.js'
import { createSerialQueue } from '../serial-queue.js'

export const CHUNK_SIZE = 1024 * 1024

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
  /** An Image's upright pixel size, when it could be read; always null for a File. */
  width: number | null
  height: number | null
  /** Whether the display URL serves a display variant rather than the original. */
  hasVariant: boolean
}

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
   * arrive, and UploadAbandonedError when the sweep takes it.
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
  const insertAttachment = db.prepare<[number, AttachmentKind, string, string, string], { id: number }>(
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
  const deleteAbandoned = db.prepare<[string]>("DELETE FROM attachments WHERE status = 'uploading' AND created_at < ?")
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
  const completeAndIndex = db.transaction((size: number, id: number, image?: PreparedImage) => {
    const variant = image?.variant
    if (variant) {
      insertVariant.run(id, DISPLAY_MIME_TYPE, variant.length)
      for (let seq = 0; seq * CHUNK_SIZE < variant.length; seq++) {
        insertVariantChunk.run(id, seq, variant.subarray(seq * CHUNK_SIZE, (seq + 1) * CHUNK_SIZE))
      }
    }
    const done = complete.get(size, image?.width ?? null, image?.height ?? null, id)
    if (done) searchIndex.reindex(done.note_id)
    return done
  })

  // Variants are made one at a time: each holds a whole decoded Image in memory.
  const oneAtATime = createSerialQueue()

  /** Why an upload's row went while it was arriving: its Note was deleted, or the sweep took it. */
  const cutOff = (noteId: number) => (noteExists.get(noteId) ? new UploadAbandonedError() : new NoteDeletedError())

  async function upload(attachment: NewAttachment, bytes: AsyncIterable<Buffer>) {
    if (!noteExists.get(attachment.noteId)) return undefined
    const { noteId, kind, filename, mimeType } = attachment
    const { id } = insertAttachment.get(noteId, kind, filename, mimeType, now().toISOString())!
    try {
      let seq = 0
      let size = 0
      let pending: Buffer[] = []
      let pendingBytes = 0
      // One INSERT per chunk, each its own short transaction: never one
      // transaction for the whole upload (it can't span an await, and the WAL
      // would grow to the file's size).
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
      const total = size
      const image =
        kind === 'image'
          ? await oneAtATime(() => prepareImage(total, () => readChunks(selectChunk, id, total)))
          : undefined
      if (!completeAndIndex(size, id, image)) throw cutOff(noteId)
      return toAttachment(selectComplete.get(id)!)
    } catch (err) {
      // Swept, or its Note deleted, while it was arriving: its row (and so its
      // next chunk's parent) is gone.
      if (!isUploading.get(id)) throw err instanceof UploadAbandonedError || err instanceof NoteDeletedError ? err : cutOff(noteId)
      deleteAttachment.run(id) // its chunks go with it
      if (isDiskFull(err)) {
        // Give the space straight back, so the next write can use it.
        reclaimSpace(db)
        log.warn({ attachmentId: id, noteId }, 'the disk is full: an upload failed and its chunks were deleted')
      }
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
  }

  function sweep() {
    const cutoff = new Date(now().getTime() - ABANDONED_AFTER_MS).toISOString()
    const { changes } = deleteAbandoned.run(cutoff)
    if (changes > 0) {
      reclaimSpace(db)
      log.info({ deleted: changes }, 'swept abandoned uploads')
    }
  }
}
