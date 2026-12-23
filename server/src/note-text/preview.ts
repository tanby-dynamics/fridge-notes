// The one-line preview shown under a Note's label in the notes list.

export const PREVIEW_MAX_LENGTH = 200

/**
 * The body's paragraphs on one line, blank ones skipped and runs of whitespace
 * collapsed, cut to PREVIEW_MAX_LENGTH. Empty when the body has no text.
 *
 * Attachment tokens are literal text until Attachments exist; once they do,
 * strip the Note's own tokens here before collapsing (ADR 0003).
 */
export function previewOf(body: string): string {
  const text = body.replace(/\s+/g, ' ').trim()
  return text.length <= PREVIEW_MAX_LENGTH ? text : `${text.slice(0, PREVIEW_MAX_LENGTH - 1).trimEnd()}…`
}
