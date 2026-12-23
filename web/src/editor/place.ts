// Putting a finished upload's Attachment into the document, in place of its
// placeholder: inline where the placeholder stood (a File), or as a block of
// its own (an Image), by its kind's placement (attachment-kinds.ts).
import type { Attachment } from '@fridge-notes/shared'
import type { Editor } from '@tiptap/core'
import { KINDS, type KindTraits } from '../attachment-kinds'

type Place = (editor: Editor, pos: number, node: string, attachmentId: number) => void

const PLACE: Record<KindTraits['placement'], Place> = {
  inline: (editor, pos, node, attachmentId) => {
    editor
      .chain()
      .insertContentAt({ from: pos, to: pos + 1 }, { type: node, attrs: { attachmentId } })
      .run()
  },
  /**
   * A block goes on its own line, so the placeholder's paragraph is split
   * around it: text before and after stays as paragraphs either side, and an
   * empty one is dropped. A paragraph stays after a block that ends the Note,
   * so there's somewhere to keep writing.
   */
  block: (editor, pos, node, attachmentId) => {
    editor.commands.command(({ tr, state }) => {
      const $pos = tr.doc.resolve(pos)
      const paragraph = $pos.parent
      const before = paragraph.content.cut(0, $pos.parentOffset)
      const after = paragraph.content.cut($pos.parentOffset + 1)
      const isLast = $pos.after() === tr.doc.content.size
      const blocks = [
        ...(before.size ? [paragraph.type.create(paragraph.attrs, before)] : []),
        state.schema.nodes[node]!.create({ attachmentId }),
        ...(after.size || isLast ? [paragraph.type.create(paragraph.attrs, after)] : []),
      ]
      tr.replaceWith($pos.before(), $pos.after(), blocks)
      return true
    })
  },
}

/** Puts an Attachment in place of the upload placeholder at `pos`. */
export function placeAttachment(editor: Editor, pos: number, { id, kind }: Pick<Attachment, 'id' | 'kind'>) {
  const { node, placement } = KINDS[kind]
  PLACE[placement](editor, pos, node, id)
}
