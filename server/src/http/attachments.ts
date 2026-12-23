// Attachment routes: one streamed multipart upload per Attachment, and the
// original's bytes served with Range support.
import multipart from '@fastify/multipart'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { Readable } from 'node:stream'
import type { AttachmentStore, ByteRange, Servable } from '../attachments/store.js'

const MiB = 1024 * 1024

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
} as const

/** The upload was over MAX_UPLOAD_MB. */
class UploadTooLargeError extends Error {
  override name = 'UploadTooLargeError'
  readonly statusCode = 413
}

export function attachmentRoutes(attachments: AttachmentStore, { maxUploadMb }: { maxUploadMb: number }): FastifyPluginAsync {
  const maxBytes = maxUploadMb * MiB
  return async (app) => {
    // Multipart ignores Fastify's bodyLimit, so the cap is set here.
    await app.register(multipart, { limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1 } })

    app.post<{ Params: { id: number }; Querystring: { kind: 'image' | 'file' } }>(
      '/api/notes/:id/attachments',
      {
        schema: {
          params: idParams,
          // The client decides the kind (the + button, or paste and drop by type).
          querystring: {
            type: 'object',
            required: ['kind'],
            properties: { kind: { type: 'string', enum: ['image', 'file'] } },
          },
        },
      },
      async (req, reply) => {
        const part = await req.file()
        if (!part) return reply.code(400).send({ error: 'no file in the upload' })
        const { file } = part
        // Past the cap, busboy stops the stream short and marks it truncated.
        async function* checked() {
          for await (const buf of file as AsyncIterable<Buffer>) yield buf
          if (file.truncated) throw new UploadTooLargeError(`This file is over the upload cap of ${maxUploadMb} MB`)
        }
        const created = await attachments.upload(
          {
            noteId: req.params.id,
            kind: req.query.kind,
            filename: part.filename || 'file',
            mimeType: part.mimetype || 'application/octet-stream',
          },
          checked(),
        )
        if (!created) {
          file.resume()
          return reply.code(404).send({ error: 'note not found' })
        }
        return reply.code(201).send(created)
      },
    )

    // The original, byte for byte.
    app.get<{ Params: { id: number } }>(
      '/api/attachments/:id',
      { schema: { params: idParams } },
      async (req, reply) => {
        const attachment = attachments.get(req.params.id)
        if (!attachment) return reply.code(404).send({ error: 'attachment not found' })
        return serve(req, reply, { ...attachment, read: (range) => attachments.read(attachment.id, range) })
      },
    )

    // What the app shows an Image from: its display variant, or the original when it has none.
    app.get<{ Params: { id: number } }>(
      '/api/attachments/:id/display',
      { schema: { params: idParams } },
      async (req, reply) => {
        const display = attachments.display(req.params.id)
        if (!display) return reply.code(404).send({ error: 'attachment not found' })
        return serve(req, reply, display)
      },
    )
  }
}

/** Sends bytes with their type and disposition, answering a Range request with 206 or 416. */
function serve(req: FastifyRequest, reply: FastifyReply, servable: Servable) {
  const { size } = servable
  reply
    .header('accept-ranges', 'bytes')
    .header('content-type', servable.mimeType)
    .header('x-content-type-options', 'nosniff')
    .header('content-disposition', contentDisposition(servable.mimeType, servable.filename))

  const range = parseRange(req.headers.range, size)
  if (range === 'unsatisfiable') {
    return reply.code(416).header('content-range', `bytes */${size}`).send()
  }
  if (range) {
    reply
      .code(206)
      .header('content-range', `bytes ${range.start}-${range.end}/${size}`)
      .header('content-length', range.end - range.start + 1)
  } else {
    reply.header('content-length', size)
  }
  return reply.send(Readable.from(servable.read(range)))
}

/** Only raster images are shown inline; anything that could run script on our origin downloads. */
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])

function contentDisposition(mimeType: string, filename: string): string {
  const type = INLINE_TYPES.has(mimeType.toLowerCase().split(';')[0]!.trim()) ? 'inline' : 'attachment'
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

/**
 * One `bytes=` range, clamped to the size. undefined means serve the whole
 * file: no Range header, several ranges, or one we can't read (RFC 9110 lets a
 * server ignore Range).
 */
function parseRange(header: string | undefined, size: number): ByteRange | 'unsatisfiable' | undefined {
  const match = header?.trim().match(/^bytes=(\d*)-(\d*)$/)
  if (!match) return undefined
  const [, from, to] = match
  if (from === '' && to === '') return undefined
  if (from === '') {
    // A suffix: the last N bytes.
    const length = Number(to)
    if (length === 0 || size === 0) return 'unsatisfiable'
    return { start: Math.max(0, size - length), end: size - 1 }
  }
  const start = Number(from)
  if (to !== '' && Number(to) < start) return undefined // not a valid range
  if (start >= size) return 'unsatisfiable'
  return { start, end: to === '' ? size - 1 : Math.min(Number(to), size - 1) }
}
