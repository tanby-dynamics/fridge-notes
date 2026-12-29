// Showing a merge (ADR 0005) in the editor: the merged text replaces only the
// blocks that changed, so an upload in progress elsewhere in the Note stays,
// and the cursor and selection stay on the line and character they were on.
// Lines count as the line merge counts them, 0 the Title. A line is usually
// one block of the document, but one holding an Image token among its text
// is several (convert.ts lineToBlocks), so blocks are mapped to lines and back.
import type { NoteText } from '@fridge-notes/shared'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { lineToBlocks, textToDocument, type AttachmentRef } from '../note-text/convert'

/** A merge as it goes into the editor. */
export interface MergeToShow {
  /** The merged text. */
  text: NoteText
  /** What the editor holds, which the merge took as mine. */
  mine: NoteText
  /** Where each of mine's lines is in `text`: 0 is the Title, 1 the body's first line. */
  lineOfMine(line: number): number
}

/** Where a position is: its line, which of the line's blocks it's in, and how far into that block. */
interface LinePlace {
  line: number
  part: number
  offset: number
}

/**
 * Where each line of `text` starts among the document's blocks (0 the
 * Title's), and where the last one ends. `blocks` is how many blocks the
 * document has: if they don't add up, each block is taken as a line.
 */
function lineStarts(text: NoteText, attachments: readonly AttachmentRef[], blocks: number): number[] {
  const starts = [0]
  let next = 1
  for (const line of text.body.split('\n')) {
    starts.push(next)
    next += lineToBlocks(line, attachments).length
  }
  starts.push(next)
  return next === blocks ? starts : Array.from({ length: blocks + 1 }, (_, i) => i)
}

/** Where the block `index` of the document starts. */
function blockStart(doc: PmNode, index: number): number {
  let start = 0
  for (let i = 0; i < index; i++) start += doc.child(i).nodeSize
  return start
}

function placeOf(doc: PmNode, starts: readonly number[], pos: number): LinePlace {
  const block = Math.min(doc.resolve(pos).index(0), doc.childCount - 1)
  let line = 0
  while (line + 2 < starts.length && starts[line + 1]! <= block) line++
  // Inside the block, past its opening.
  return { line, part: block - starts[line]!, offset: Math.max(0, pos - blockStart(doc, block) - 1) }
}

function positionOf(doc: PmNode, starts: readonly number[], { line, part, offset }: LinePlace): number {
  const at = Math.max(0, Math.min(line, starts.length - 2))
  const last = starts[at + 1]! - 1
  const index = Math.min(starts[at]! + part, last, doc.childCount - 1)
  return blockStart(doc, index) + 1 + Math.min(offset, doc.child(index).content.size)
}

/**
 * Puts the merged text in the editor in place of what's there, `merge.mine`.
 * `attachments` are those the merged text's tokens may refer to. Not
 * undoable: undo mustn't take out someone else's lines.
 */
export function showMerge(
  editor: Editor,
  { text, mine, lineOfMine }: MergeToShow,
  attachments: readonly AttachmentRef[],
): void {
  const { state } = editor
  const before = state.doc
  const after = state.schema.nodeFromJSON(textToDocument(text, attachments))
  const mineStarts = lineStarts(mine, attachments, before.childCount)
  const anchor = placeOf(before, mineStarts, state.selection.anchor)
  const head = placeOf(before, mineStarts, state.selection.head)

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
  const mergedStarts = lineStarts(text, attachments, tr.doc.childCount)
  const moved = (place: LinePlace) =>
    tr.doc.resolve(positionOf(tr.doc, mergedStarts, { ...place, line: lineOfMine(place.line) }))
  tr.setSelection(TextSelection.between(moved(anchor), moved(head)))
  editor.view.dispatch(tr)
}
