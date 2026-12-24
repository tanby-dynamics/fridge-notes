// List items in the editor (note-text/lists.ts). In the stored text a list
// item's marker is part of its line; in the editor it's the paragraph's
// `listMarker` attribute instead, never text, so the cursor can't land in it.
// The paragraph shows a bullet or its number in a hanging indent.
//
// A paragraph whose text starts with a marker (typed, or pasted as plain text)
// becomes a list item. Enter in one starts the next with the next marker;
// Enter in an empty one ends the list. A numbered item inserted that way
// renumbers the numbered items after it. Backspace at the start of one makes
// it an ordinary paragraph again.
import { Paragraph } from '@tiptap/extension-paragraph'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { listMarker } from '../note-text/lists'

/** Turns every paragraph whose text starts with a marker into a list item, the marker moved out of its text. */
function markLists(tr: Transaction, doc: PMNode) {
  doc.forEach((block, offset) => {
    if (block.type.name !== 'paragraph' || block.attrs.listMarker) return
    const first = block.firstChild
    const list = first?.isText ? listMarker(first.text ?? '') : null
    if (!list) return
    const pos = tr.mapping.map(offset)
    tr.delete(pos + 1, pos + 1 + list.marker.length)
    tr.setNodeAttribute(pos, 'listMarker', list.marker)
  })
}

/**
 * Renumbers the numbered list items that follow the one at `pos`, each one
 * more than the item before, up to the first block that isn't one.
 */
function renumberAfter(tr: Transaction, pos: number) {
  let previous = tr.doc.nodeAt(pos)
  let at = pos + (previous?.nodeSize ?? 0)
  while (previous && at < tr.doc.content.size) {
    const block = tr.doc.nodeAt(at)
    const marker = block?.type.name === 'paragraph' ? block.attrs.listMarker : null
    const wanted = listMarker(String(previous.attrs.listMarker ?? ''))?.next
    if (typeof marker !== 'string' || marker === '- ' || !wanted || wanted === '- ') return
    if (marker !== wanted) tr.setNodeAttribute(at, 'listMarker', wanted)
    previous = tr.doc.nodeAt(at)
    at += block!.nodeSize
  }
}

const markListsKey = new PluginKey<boolean>('markLists')

/**
 * Keeps the list items in step with the text. Changes made while an input
 * method is composing are left alone until the composition ends, as Links are.
 */
const markListsPlugin = () =>
  new Plugin<boolean>({
    key: markListsKey,
    state: {
      init: () => false,
      apply: (tr, dirty) => (tr.getMeta(markListsKey) === 'clean' ? false : dirty || tr.docChanged),
    },
    appendTransaction(trs, _old, state) {
      if (!markListsKey.getState(state)) return null
      if (trs.some((tr) => tr.getMeta('composition') !== undefined)) return null
      const tr = state.tr
      markLists(tr, state.doc)
      return tr.setMeta(markListsKey, 'clean')
    },
    view: () => ({
      update(view) {
        if (!view.composing && markListsKey.getState(view.state)) view.dispatch(view.state.tr)
      },
    }),
  })

export const ListParagraph = Paragraph.extend({
  addAttributes() {
    return {
      listMarker: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-list-marker'),
        renderHTML: ({ listMarker: marker }) => {
          const list = typeof marker === 'string' ? listMarker(marker) : null
          return list ? { 'data-list-marker': list.marker, 'data-marker': list.shown, class: 'note-list-item' } : {}
        },
      },
    }
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        const marker = $from.parent.type === this.type ? $from.parent.attrs.listMarker : null
        const list = typeof marker === 'string' ? listMarker(marker) : null
        if (!empty || !list) return false
        return editor.commands.command(({ tr }) => {
          if ($from.parent.content.size === 0) {
            // An empty list item: the list ends here.
            tr.setNodeAttribute($from.before(), 'listMarker', null)
            return true
          }
          tr.split($from.pos, 1, [{ type: this.type, attrs: { listMarker: list.next } }])
          // The new item starts just past the end of the one split.
          renumberAfter(tr, $from.pos + 1)
          tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2))
          tr.scrollIntoView()
          return true
        })
      },
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset !== 0 || $from.parent.type !== this.type || !$from.parent.attrs.listMarker) return false
        return editor.commands.command(({ tr }) => {
          tr.setNodeAttribute($from.before(), 'listMarker', null)
          return true
        })
      },
    }
  },

  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), markListsPlugin()]
  },
})
