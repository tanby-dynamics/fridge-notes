// GET /api/notes/:id/pdf?tz=<IANA zone>: the Note as a PDF, inline, named after
// its label. ⋯ → Export PDF points a new tab here, so every failure answers
// with a plain page that tab can show. Server failures are logged; a bad
// request (a time zone that doesn't exist) is only answered, with 400.
import { noteLabel, type NotePrinter } from '@fridge-notes/shared'
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify'
import type { AttachmentStore } from '../attachments/store.js'
import type { NotesStore } from '../notes/store.js'
import type { PdfExporter, Served } from '../pdf/exporter.js'

/** The longest a PDF's filename gets, before ".pdf", in characters. */
export const MAX_FILENAME_LENGTH = 100

export function pdfRoutes(
  notes: NotesStore,
  attachments: AttachmentStore,
  exporter: PdfExporter,
  printer: () => Promise<NotePrinter>,
): FastifyPluginAsync {
  return async (app) => {
    app.get<{ Params: { id: number }; Querystring: { tz?: string } }>(
      '/api/notes/:id/pdf',
      {
        schema: {
          params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
          querystring: { type: 'object', properties: { tz: { type: 'string' } } },
        },
      },
      async (req, reply) => {
        const note = notes.get(req.params.id)
        if (!note) return reply.code(404).type('text/html; charset=utf-8').send(page('This note doesn’t exist any more.'))
        const timeZone = req.query.tz || 'UTC'
        // The client's mistake, not ours: answered, but not logged as a failure.
        if (!isTimeZone(timeZone)) {
          return reply.code(400).type('text/html; charset=utf-8').send(page('Couldn’t export this note as a PDF: the browser sent a time zone that doesn’t exist.'))
        }
        try {
          const zone = { timeZone, locale: acceptedLocale(req) }
          const origin = requestOrigin(req)
          const printable = { ...note, attachments: attachments.list(note.id) }
          const html = (await printer()).noteHtml(printable, { ...zone, origin })
          const pdf = await exporter.print({ html, timeZone: zone.timeZone, serve: (url) => serveLocal(app, origin, url) })
          return reply
            .type('application/pdf')
            .header('content-disposition', inlineDisposition(pdfFilename(noteLabel(note, zone))))
            .send(Buffer.from(pdf))
        } catch (err) {
          req.log.error({ err, noteId: note.id }, 'pdf export failed')
          return reply
            .code(500)
            .type('text/html; charset=utf-8')
            .send(page('Couldn’t export this note as a PDF. Close this tab and try again.'))
        }
      },
    )
  }
}

/**
 * The Note's label as a filename: characters that aren't safe in a filename
 * on Windows, macOS or Linux become "_", and it's cut to MAX_FILENAME_LENGTH.
 */
export function pdfFilename(label: string): string {
  const safe = label
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
    .replace(/\s+/g, ' ')
    .trim()
  const cut = [...safe].slice(0, MAX_FILENAME_LENGTH).join('').replace(/[ .]+$/, '')
  return `${cut || 'note'}.pdf`
}

/** RFC 6266: an ASCII filename for old clients, and the exact one in UTF-8. */
const inlineDisposition = (filename: string) =>
  `inline; filename="${filename.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`

/** Where the export was requested from, as the client sees it (through a reverse proxy, too). */
function requestOrigin(req: FastifyRequest): string {
  const first = (h: string | string[] | undefined) => (Array.isArray(h) ? h[0] : h)?.split(',')[0]?.trim()
  const proto = first(req.headers['x-forwarded-proto']) ?? req.protocol
  const host = first(req.headers['x-forwarded-host']) ?? req.headers.host ?? 'localhost'
  return new URL(`${proto === 'https' ? 'https' : 'http'}://${host}`).origin
}

/** Whether zone is an IANA time zone this runtime knows, such as "Australia/Sydney". */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The browser's first language, so dates are formatted as on its screen. */
function acceptedLocale(req: FastifyRequest): string | undefined {
  const tag = req.headers['accept-language']?.split(',')[0]?.split(';')[0]?.trim()
  if (!tag || tag === '*') return undefined
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(tag)[0]
  } catch {
    return undefined
  }
}

/** Answers the page's requests for the app's own Attachments in process; refuses anything else. */
async function serveLocal(app: FastifyInstance, origin: string, url: string): Promise<Served | undefined> {
  if (!url.startsWith(`${origin}/api/attachments/`)) return undefined
  const res = await app.inject({ method: 'GET', url: url.slice(origin.length) })
  const type = res.headers['content-type']
  return { status: res.statusCode, contentType: typeof type === 'string' ? type : undefined, body: res.rawPayload }
}

const page = (message: string) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PDF export failed</title></head>
<body style="font: 1rem system-ui, sans-serif; color: #292524; margin: 2rem; text-align: center">
<p>${message}</p>
</body>
</html>`
