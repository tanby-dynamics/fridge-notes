// Every way of asking for a new line goes through the one Enter keymap: the
// Title rule in the Title, a new paragraph in the body. Hard breaks aren't
// stored (ADR 0003), so there is no line break to insert.
import { Extension } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

function pressEnter(view: EditorView): boolean {
  const event = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })
  return view.someProp('handleKeyDown', (f) => f(view, event)) ?? false
}

/**
 * Moves the editor's cursor to where the browser's is. The browser says the
 * cursor moved a moment after it does. ProseMirror catches up before every key
 * but Enter in Chrome on Android; there, it takes a move it hears of just after
 * Enter for Enter's own doing, and splits the line where the cursor was.
 */
function catchUpWithCursor(view: EditorView) {
  const { state } = view
  const dom = view.dom.ownerDocument.getSelection()
  // While composing, ProseMirror follows the cursor with the text.
  if (view.composing || !(state.selection instanceof TextSelection) || !dom?.anchorNode || !dom.focusNode) return
  if (!view.dom.contains(dom.anchorNode) || !view.dom.contains(dom.focusNode)) return
  const anchor = state.doc.resolve(view.posAtDOM(dom.anchorNode, dom.anchorOffset))
  const head = state.doc.resolve(view.posAtDOM(dom.focusNode, dom.focusOffset))
  const selection = TextSelection.between(anchor, head)
  if (!selection.eq(state.selection)) view.dispatch(state.tr.setSelection(selection))
}

export const EnterOnly = Extension.create({
  name: 'enterOnly',

  addKeyboardShortcuts() {
    return {
      'Shift-Enter': ({ editor }) => pressEnter(editor.view),
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            // Chrome on Android doesn't send usable Enter keydowns, so
            // ProseMirror lets the browser split the block itself, which
            // splits the Title. Take over the input events instead.
            beforeinput(view, event) {
              if (event.inputType !== 'insertParagraph' && event.inputType !== 'insertLineBreak') return false
              event.preventDefault()
              catchUpWithCursor(view)
              pressEnter(view)
              return true
            },
          },
        },
      }),
    ]
  },
})
