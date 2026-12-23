// Note-text conversion: pure functions between a Note's stored text (ADR 0003)
// and the editor's TipTap document (schema `title block+`).
//
// Stored body: plain text, one line per paragraph, no hard breaks.
// Later tickets add Attachment tokens (`[[attachment:<id>]]`) and paste
// flattening here, so the editor never has to know the stored format.
//
// Links aren't stored: they're found again with the shared linkify rule each
// time text becomes a document, and dropped again on the way back.
import { findLinks } from '@fridge-notes/shared'
import type { JSONContent } from '@tiptap/core'

export interface NoteText {
  /** null when the Note is untitled. */
  title: string | null
  body: string
}

const node = (type: string, content: JSONContent[]): JSONContent =>
  content.length ? { type, content } : { type }

const plain = (text: string): JSONContent[] => (text === '' ? [] : [{ type: 'text', text }])

/** A paragraph's text, with each Link it contains carrying a Link mark. */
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

export function textToDocument({ title, body }: NoteText): JSONContent {
  return {
    type: 'doc',
    content: [
      // The Title takes no marks, so a URL in it stays plain text.
      node('title', plain(title ?? '')),
      ...body.split('\n').map((line) => node('paragraph', linkified(line))),
    ],
  }
}

const plainText = (n: JSONContent): string =>
  n.type === 'text' ? (n.text ?? '') : (n.content ?? []).map(plainText).join('')

export function documentToText(doc: JSONContent): NoteText {
  const [titleNode, ...blocks] = doc.content ?? []
  const title = titleNode ? plainText(titleNode).trim() : ''
  return {
    title: title === '' ? null : title,
    body: blocks.map(plainText).join('\n'),
  }
}
