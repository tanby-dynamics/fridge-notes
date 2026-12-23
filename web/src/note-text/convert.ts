// Note-text conversion: pure functions between a Note's stored text (ADR 0003)
// and the editor's TipTap document (schema `title block+`).
//
// Stored body: plain text, one line per paragraph, no hard breaks.
// Later tickets add Attachment tokens (`[[attachment:<id>]]`) and paste
// flattening here, so the editor never has to know the stored format.
import type { JSONContent } from '@tiptap/core'

export interface NoteText {
  /** null when the Note is untitled. */
  title: string | null
  body: string
}

const textContent = (text: string): JSONContent[] | undefined =>
  text === '' ? undefined : [{ type: 'text', text }]

const node = (type: string, text: string): JSONContent => {
  const content = textContent(text)
  return content ? { type, content } : { type }
}

export function textToDocument({ title, body }: NoteText): JSONContent {
  return {
    type: 'doc',
    content: [node('title', title ?? ''), ...body.split('\n').map((line) => node('paragraph', line))],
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
