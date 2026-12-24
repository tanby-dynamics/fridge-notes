// Note-text conversion: pure functions between a Note's stored text (ADR 0003)
// and the editor's TipTap document (schema `title block+`).
//
// Stored body: plain text, one line per paragraph, no hard breaks. Each
// Attachment is an `[[attachment:<id>]]` token. A File token can sit anywhere
// in a line and becomes an inline `file` node; an Image token sits on its own
// line and becomes an `image` block. A token counts only if its id is an
// Attachment of the same Note; anything else stays literal text.
//
// Links aren't stored: they're found again with the shared linkify rule each
// time text becomes a document, and dropped again on the way back.
import { attachmentToken, findLinks, normaliseTitle, splitAtTokens, type AttachmentKind, type NoteText } from '@fridge-notes/shared'
import type { JSONContent } from '@tiptap/core'
import { KINDS, kindOfNode, type KindTraits } from '../attachment-kinds'
import { listMarker } from './lists'

/** What the conversion needs to know of a Note's Attachments. */
export interface AttachmentRef {
  id: number
  kind: AttachmentKind
}

/** The editor's node names besides the Attachments' (attachment-kinds.ts): the Title and uploads in progress. */
export const TITLE_NODE = 'title'
export const UPLOAD_NODE = 'attachmentUpload'

/** Which tokens count where a node of this placement can go, and the node each becomes. */
function placed(attachments: readonly AttachmentRef[], placement: KindTraits['placement']) {
  const kinds = new Map<number, AttachmentKind>()
  for (const a of attachments) if (KINDS[a.kind].placement === placement) kinds.set(a.id, a.kind)
  return {
    isOwn: (id: number) => kinds.has(id),
    node: (id: number): JSONContent => ({ type: KINDS[kinds.get(id)!].node, attrs: { attachmentId: id } }),
  }
}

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
 * One stored line as a paragraph's content: tokens of the Note's own inline
 * Attachments (Files) as inline nodes, and the text between them linkified
 * separately, so a URL never runs into a token.
 */
export function lineToContent(line: string, attachments: readonly AttachmentRef[] = []): JSONContent[] {
  const inline = placed(attachments, 'inline')
  return splitAtTokens(line, inline.isOwn).flatMap((segment) =>
    'text' in segment ? linkified(segment.text) : [inline.node(segment.attachmentId)],
  )
}

/**
 * One stored line as blocks: usually one paragraph. A block Attachment's
 * (an Image's) token is a block of its own, so a line holding one (which the
 * editor never writes, but pasted or hand-made text can) is split around it,
 * and the text either side of it becomes a paragraph.
 */
export function lineToBlocks(line: string, attachments: readonly AttachmentRef[] = []): JSONContent[] {
  const block = placed(attachments, 'block')
  const toBlocks = (text: string) => {
    const segments = splitAtTokens(text, block.isOwn)
    if (segments.length === 0) return [node('paragraph', [])]
    return segments.map((segment) =>
      'text' in segment ? node('paragraph', lineToContent(segment.text, attachments)) : block.node(segment.attachmentId),
    )
  }
  // A list item's marker isn't text in the editor: it's its paragraph's
  // `listMarker` (lists.ts). A line whose marker an Image follows stays as text.
  const list = listMarker(line)
  if (list) {
    const [first, ...rest] = toBlocks(line.slice(list.marker.length))
    if (first!.type === 'paragraph') return [{ ...first, attrs: { listMarker: list.marker } }, ...rest]
  }
  return toBlocks(line)
}

export function textToDocument({ title, body }: NoteText, attachments: readonly AttachmentRef[] = []): JSONContent {
  return {
    type: 'doc',
    content: [
      // The Title takes no marks, so a URL in it stays plain text.
      node(TITLE_NODE, plain(title ?? '')),
      ...body.split('\n').flatMap((line) => lineToBlocks(line, attachments)),
    ],
  }
}

/**
 * A node's stored text: its own text, a token for an Attachment, nothing for
 * an upload in progress. A list item's line starts with its marker.
 */
const plainText = (n: JSONContent): string => {
  if (n.type === 'text') return n.text ?? ''
  if (kindOfNode(n.type)) return attachmentToken(Number(n.attrs?.attachmentId))
  const marker = n.type === 'paragraph' && typeof n.attrs?.listMarker === 'string' ? n.attrs.listMarker : ''
  return marker + (n.content ?? []).map(plainText).join('')
}

export function documentToText(doc: JSONContent): NoteText {
  const [titleNode, ...blocks] = doc.content ?? []
  return {
    title: normaliseTitle(titleNode ? plainText(titleNode) : null),
    body: blocks.map(plainText).join('\n'),
  }
}
