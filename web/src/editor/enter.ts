// Every way of asking for a new line goes through the one Enter keymap: the
// Title rule in the Title, a new paragraph in the body. Hard breaks aren't
// stored (ADR 0003), so there is no line break to insert.
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

function pressEnter(view: EditorView): boolean {
  const event = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })
  return view.someProp('handleKeyDown', (f) => f(view, event)) ?? false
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
              pressEnter(view)
              return true
            },
          },
        },
      }),
    ]
  },
})
