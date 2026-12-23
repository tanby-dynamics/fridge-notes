// The contract between the server's PDF exporter and the web package's print
// renderer (web/src/pdf/render.tsx, built to web/dist-pdf/render.js). The
// renderer draws a Note with the UI's own components (ADR 0002); the server
// prints its HTML with Chromium.
import type { LabelZone } from './note-label.js'
import type { AttachmentKind, NoteText } from './note-text.js'

/**
 * A4 portrait's page margin, in millimetres, on every side. The exporter sets
 * it on the page, and the renderer caps an Image's height to fit within it.
 */
export const PDF_MARGIN_MM = 18

/** What the renderer needs of an Attachment. */
export interface PrintAttachment {
  id: number
  kind: AttachmentKind
  filename: string
  mimeType: string
  /** Bytes. */
  size: number
  /** An Image's pixel size, when it could be read: it sets the printed aspect ratio before the Image loads. */
  width?: number | null
  height?: number | null
}

export interface PrintableNote extends NoteText {
  /** ISO 8601, UTC. */
  createdAt: string
  /** The Note's complete Attachments, which its tokens refer to. */
  attachments: readonly PrintAttachment[]
}

export interface PrintOptions extends LabelZone {
  /** Where the export was requested from, such as "http://fridge.lan:3000": File pills and Images link there. */
  origin: string
}

/** The built renderer module's exports. */
export interface NotePrinter {
  /** A whole HTML document, its CSS inlined, ready for Chromium to print. */
  noteHtml(note: PrintableNote, options: PrintOptions): string
}
