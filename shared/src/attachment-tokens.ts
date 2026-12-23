// Attachment tokens (ADR 0003): each Image or File is written into a Note's
// body as `[[attachment:<id>]]`. A token counts only if its id is an Attachment
// of the same Note; anything else is literal text, so there's no escaping.

const TOKEN = /\[\[attachment:(\d+)\]\]/g

/** The token for an Attachment, as it's stored in the body. */
export const attachmentToken = (id: number): string => `[[attachment:${id}]]`

/** A run of text, or one Attachment token that counts. */
export type TokenSegment = { text: string } | { attachmentId: number }

/**
 * Splits text at the tokens of the Note's own Attachments, in order. Tokens
 * that don't count stay in the text around them. Never returns empty text.
 */
export function splitAtTokens(text: string, isOwnAttachment: (id: number) => boolean): TokenSegment[] {
  const segments: TokenSegment[] = []
  let at = 0
  for (const match of text.matchAll(TOKEN)) {
    const id = Number(match[1])
    if (!isOwnAttachment(id)) continue
    if (match.index > at) segments.push({ text: text.slice(at, match.index) })
    segments.push({ attachmentId: id })
    at = match.index + match[0].length
  }
  if (at < text.length) segments.push({ text: text.slice(at) })
  return segments
}

/**
 * The text with the Note's own Attachment tokens taken out (for previews and
 * the search index). Each becomes a space, so the words either side stay apart.
 */
export function stripTokens(text: string, isOwnAttachment: (id: number) => boolean): string {
  return splitAtTokens(text, isOwnAttachment)
    .map((s) => ('text' in s ? s.text : ' '))
    .join('')
}
