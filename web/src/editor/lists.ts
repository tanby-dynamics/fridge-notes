// List items in the editor (note-text/lists.ts). In the stored text a list
// item's marker is part of its line; in the editor it's the paragraph's
// `listMarker` attribute instead, never text, so the cursor can't land in it.
// The paragraph shows a bullet, its number or a checkbox in a hanging indent.
//
// A paragraph whose text starts with a marker (typed, or pasted as plain text)
// becomes a list item, and a bullet whose text starts with "[ ] " or "[x] "
// becomes a checkbox. Tapping a checkbox changes its marker, so ticking is an
// edit like any other. Enter in one starts the next with the next marker;
// Enter in an empty one ends the list. A numbered item inserted that way
// renumbers the numbered items after it. Backspace at the start of one makes
// it an ordinary paragraph again.
import { Paragraph } from '@tiptap/extension-paragraph'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { checkboxMarker, listMarker, type ListMarker } from '../note-text/lists'

/** The list marker a block carries, or null if it isn't a list item. */
function markerOf(block: PMNode | null | undefined): ListMarker | null {
  const marker: unknown = block?.type.name === 'paragraph' ? block.attrs.listMarker : null
  return typeof marker === 'string' ? listMarker(marker) : null
}

/** Turns every paragraph whose text starts with a marker into a list item, the marker moved out of its text. */
function markLists(tr: Transaction, doc: PMNode) {
  doc.forEach((block, offset) => {
    if (block.type.name !== 'paragraph' || !block.firstChild?.isText) return
    // Read as the stored line, so a bullet already marked can turn out to be a checkbox.
    const current = markerOf(block)?.marker ?? ''
    const list = listMarker(current + (block.firstChild.text ?? ''))
    if (!list || list.marker === current) return
    const pos = tr.mapping.map(offset)
    tr.delete(pos + 1, pos + 1 + list.marker.length - current.length)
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
    const before = markerOf(previous)
    const list = markerOf(block)
    if (before?.kind !== 'number' || list?.kind !== 'number') return
    if (list.marker !== before.next) tr.setNodeAttribute(at, 'listMarker', before.next)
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

/**
 * A list item's checkbox. `getPos` gives the start of the item's text. The
 * label around the box is there to be tapped: it fills the hanging indent.
 */
function checkbox(view: EditorView, getPos: () => number | undefined, checked: boolean): HTMLElement {
  const label = document.createElement('label')
  label.className = 'note-checkbox'
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.checked = checked
  box.setAttribute('aria-label', 'Done')
  label.append(box)
  // Leaves the focus where it is, so a tap doesn't bring up a phone's keyboard.
  label.addEventListener('mousedown', (event) => event.preventDefault())
  box.addEventListener('change', () => {
    const pos = getPos()
    if (pos === undefined) return
    const focused = document.activeElement === box
    view.dispatch(view.state.tr.setNodeAttribute(pos - 1, 'listMarker', checkboxMarker(box.checked)))
    // The box is drawn again; someone ticking from the keyboard stays on it.
    if (focused) (view.nodeDOM(pos - 1) as Element | null)?.querySelector<HTMLElement>('.note-checkbox input')?.focus()
  })
  return label
}

/** Draws the checkboxes. They're decorations, so they're never part of the text or of what's copied. */
const checkboxesPlugin = () =>
  new Plugin({
    key: new PluginKey('checkboxes'),
    props: {
      decorations({ doc }) {
        const boxes: Decoration[] = []
        doc.forEach((block, offset) => {
          const list = markerOf(block)
          if (list?.kind !== 'checkbox') return
          const { checked } = list
          boxes.push(
            Decoration.widget(offset + 1, (view, getPos) => checkbox(view, getPos, checked), {
              key: checked ? 'ticked' : 'unticked',
              side: -1,
              ignoreSelection: true,
              // Taps and keys on the box are its own, not the editor's.
              stopEvent: () => true,
            }),
          )
        })
        return DecorationSet.create(doc, boxes)
      },
    },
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
        const list = markerOf($from.parent)
        if (!empty || !list) return false
        return editor.commands.command(({ tr }) => {
          if ($from.parent.content.size === 0) {
            // An empty list item: the list ends here.
            tr.setNodeAttribute($from.before(), 'listMarker', null)
            return true
          }
          tr.split($from.pos, 1, [{ type: this.type, attrs: { listMarker: list.next } }])
          // At the start of a checkbox's text, all of it moves down: its tick goes with it.
          if (list.kind === 'checkbox' && $from.parentOffset === 0) {
            tr.setNodeAttribute($from.before(), 'listMarker', list.next)
            tr.setNodeAttribute($from.pos + 1, 'listMarker', list.marker)
          }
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
    return [...(this.parent?.() ?? []), markListsPlugin(), checkboxesPlugin()]
  },
})
