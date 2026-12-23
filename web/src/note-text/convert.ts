// Note-text conversion: pure functions between a Note's stored text (ADR 0003)
// and the editor's TipTap document (schema `title block+`).
//
// Stored body: plain text, one line per paragraph, no hard breaks. Each File
// is an `[[attachment:<id>]]` token, which can sit anywhere in a line and
// becomes an inline `file` node. A token counts only if its id is an
// Attachment of the same Note; anything else stays literal text.
//
// Links aren't stored: they're found again with the shared linkify rule each
// time text becomes a document, and dropped again on the way back.
import { attachmentToken, findLinks, splitAtTokens } from '@fridge-notes/shared'
import type { JSONContent } from '@tiptap/core'

export interface NoteText {
  /** null when the Note is untitled. */
  title: string | null
  body: string
}

/** What the conversion needs to know of a Note's Attachments. */
export interface AttachmentRef {
  id: number
  kind: 'image' | 'file'
}

/** The editor's node names for Attachments and uploads in progress. */
export const FILE_NODE = 'file'
export const UPLOAD_NODE = 'fileUpload'

const node = (type: string, content: JSONContent[]): JSONContent =>
  content.length ? { type, content } : { type }

const plain = (text: string): JSONContent[] => (text === '' ? [] : [{ type: 'text', text }])

/** Text with each Link it contains carrying a Link mark. */
function linkified(text: string): JSONContent[] {
  const content: JSONContent[] = []
  let at = 0
  for (const { href, start, end } of findLinks(text)) {
    content.push(...plain(text.slice(at, start)))
    content.push({ type: 'text', text: text.slice(start, end), marks: [{ type: 'link', attrs: { href } }] })
    at = end
  }
  content.push(...plain(text.slice(at)))
  return content
}

/**
 * One stored line as a paragraph's content: File tokens of the Note's own
 * Files as inline nodes, and the text between them linkified separately, so a
 * URL never runs into a token.
 */
export function lineToContent(line: string, attachments: readonly AttachmentRef[] = []): JSONContent[] {
  // Images come with #27; until then only File tokens count.
  const files = new Set(attachments.filter((a) => a.kind === 'file').map((a) => a.id))
  return splitAtTokens(line, (id) => files.has(id)).flatMap((segment) =>
    'text' in segment ? linkified(segment.text) : [{ type: FILE_NODE, attrs: { attachmentId: segment.attachmentId } }],
  )
}

export function textToDocument({ title, body }: NoteText, attachments: readonly AttachmentRef[] = []): JSONContent {
  return {
    type: 'doc',
    content: [
      // The Title takes no marks, so a URL in it stays plain text.
      node('title', plain(title ?? '')),
      ...body.split('\n').map((line) => node('paragraph', lineToContent(line, attachments))),
    ],
  }
}

/** A node's stored text: its own text, a token for a File, nothing for an upload in progress. */
const plainText = (n: JSONContent): string => {
  if (n.type === 'text') return n.text ?? ''
  if (n.type === FILE_NODE) return attachmentToken(Number(n.attrs?.attachmentId))
  return (n.content ?? []).map(plainText).join('')
}

export function documentToText(doc: JSONContent): NoteText {
  const [titleNode, ...blocks] = doc.content ?? []
  const title = titleNode ? plainText(titleNode).trim() : ''
  return {
    title: title === '' ? null : title,
    body: blocks.map(plainText).join('\n'),
  }
}
