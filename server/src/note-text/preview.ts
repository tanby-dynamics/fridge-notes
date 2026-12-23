// The one-line preview shown under a Note's label in the notes list.
import { stripTokens } from '@fridge-notes/shared'

export const PREVIEW_MAX_LENGTH = 200

/**
 * The body's paragraphs on one line, blank ones skipped and runs of whitespace
 * collapsed, cut to PREVIEW_MAX_LENGTH. Empty when the body has no text.
 *
 * The Note's own Attachment tokens are left out; any other token is literal
 * text and stays (ADR 0003).
 */
export function previewOf(body: string, attachmentIds: ReadonlySet<number> = new Set()): string {
  const text = stripTokens(body, (id) => attachmentIds.has(id)).replace(/\s+/g, ' ').trim()
  return text.length <= PREVIEW_MAX_LENGTH ? text : `${text.slice(0, PREVIEW_MAX_LENGTH - 1).trimEnd()}…`
}
