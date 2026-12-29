// Showing a merge (ADR 0005) in the editor: the merged text replaces only the
// blocks that changed, so an upload in progress elsewhere in the Note stays,
// and the cursor and selection stay on the line and character they were on.
// Each block of the document after the Title is one line of the body, so a
// block's index is its line (0 the Title), as the line merge counts them.
import type { NoteText } from '@fridge-notes/shared'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { textToDocument, type AttachmentRef } from '../note-text/convert'

/** Where a position is: the block it's in (its line) and how far into that block. */
interface LinePlace {
  line: number
  offset: number
}

function placeOf(doc: PmNode, pos: number): LinePlace {
  const line = Math.min(doc.resolve(pos).index(0), doc.childCount - 1)
  let start = 0
  for (let i = 0; i < line; i++) start += doc.child(i).nodeSize
  // Inside the block, past its opening.
  return { line, offset: Math.max(0, pos - start - 1) }
}

function positionOf(doc: PmNode, { line, offset }: LinePlace): number {
  const index = Math.max(0, Math.min(line, doc.childCount - 1))
  let start = 0
  for (let i = 0; i < index; i++) start += doc.child(i).nodeSize
  return start + 1 + Math.min(offset, doc.child(index).content.size)
}

/**
 * Puts `text` in the editor in place of what's there. `lineOfMine` maps each
 * line now in the editor to its line in `text`. Not undoable: undo mustn't
 * take out someone else's lines.
 */
export function showMerge(
  editor: Editor,
  text: NoteText,
  attachments: readonly AttachmentRef[],
  lineOfMine: (line: number) => number,
): void {
  const { state } = editor
  const before = state.doc
  const after = state.schema.nodeFromJSON(textToDocument(text, attachments))
  const anchor = placeOf(before, state.selection.anchor)
  const head = placeOf(before, state.selection.head)

  const tr = state.tr.setMeta('addToHistory', false)
  const start = before.content.findDiffStart(after.content)
  if (start !== null) {
    let { a: endBefore, b: endAfter } = before.content.findDiffEnd(after.content)!
    // When the change repeats what's next to it, the two ends can cross the start.
    const overlap = start - Math.min(endBefore, endAfter)
    if (overlap > 0) {
      endBefore += overlap
      endAfter += overlap
    }
    tr.replace(start, endBefore, after.slice(start, endAfter))
  }
  const moved = (place: LinePlace) => tr.doc.resolve(positionOf(tr.doc, { ...place, line: lineOfMine(place.line) }))
  tr.setSelection(TextSelection.between(moved(anchor), moved(head)))
  editor.view.dispatch(tr)
}
