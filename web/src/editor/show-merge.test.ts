// @vitest-environment happy-dom
// Showing a merge in a real editor: the merged text goes in and the cursor
// stays on its line, counted as the line merge counts lines.
import type { NoteText } from '@fridge-notes/shared'
import { Editor, Node } from '@tiptap/core'
import { Document } from '@tiptap/extension-document'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Text } from '@tiptap/extension-text'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { documentToText, textToDocument, type AttachmentRef } from '../note-text/convert'
import { mergeNote } from '../note-text/merge'
import { showMerge } from './show-merge'
import { Title } from './title'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

/** The Image block, without its React view. */
const Image = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  addAttributes: () => ({ attachmentId: { default: null } }),
  renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
})

const attachments: AttachmentRef[] = [{ id: 5, kind: 'image' }]
const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((e) => e.destroy()))

function editorHolding(text: NoteText) {
  const editor = new Editor({
    extensions: [Document.extend({ content: 'title block+' }), Title, Paragraph, Text, Image],
    content: textToDocument(text, attachments),
  })
  editors.push(editor)
  return editor
}

/** Puts the cursor `offset` characters into the block holding `text`. */
function cursorIn(editor: Editor, text: string, offset: number) {
  let at = -1
  editor.state.doc.forEach((block, pos) => {
    if (at < 0 && block.textContent === text) at = pos + 1 + offset
  })
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

const cursor = (editor: Editor) => {
  const { $head } = editor.state.selection
  return { block: $head.parent.textContent, offset: $head.parentOffset }
}

describe('showing a merge', () => {
  it('puts the merged text in', () => {
    const mine = note('Shopping', 'milk')
    const editor = editorHolding(mine)
    const merge = mergeNote(mine, mine, note('Shopping', 'milk', 'tea'))

    showMerge(editor, { text: merge.settle([]), mine, lineOfMine: (l) => merge.lineOfMine([], l) }, attachments)

    expect(documentToText(editor.getJSON())).toEqual(note('Shopping', 'milk', 'tea'))
  })

  it('keeps the cursor on its line when a line holds an Image token among its text', () => {
    // A line the editor shows as three blocks: text, the Image, text.
    const mine = note('Shopping', 'see [[attachment:5]] here', 'tea')
    const editor = editorHolding(mine)
    cursorIn(editor, 'tea', 2)
    const merge = mergeNote(mine, mine, note('Shopping', 'bread', 'see [[attachment:5]] here', 'tea'))

    showMerge(editor, { text: merge.settle([]), mine, lineOfMine: (l) => merge.lineOfMine([], l) }, attachments)

    expect(cursor(editor)).toEqual({ block: 'tea', offset: 2 })
  })

  it('keeps the cursor in its part of a line that holds an Image token', () => {
    const mine = note('Shopping', 'see [[attachment:5]] here')
    const editor = editorHolding(mine)
    cursorIn(editor, ' here', 3)
    const merge = mergeNote(mine, mine, note('Shopping', 'bread', 'see [[attachment:5]] here'))

    showMerge(editor, { text: merge.settle([]), mine, lineOfMine: (l) => merge.lineOfMine([], l) }, attachments)

    expect(cursor(editor)).toEqual({ block: ' here', offset: 3 })
  })
})
