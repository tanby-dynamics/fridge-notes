// The Title node: the first node of the one-document editor (`title block+`).
// It looks and scrolls like the Note's first line, and its keyboard rules keep
// it a single line that can't be merged into or split.
import { Node } from '@tiptap/core'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { TITLE_NODE } from '../note-text/convert'

/** Whether the cursor (the selection's start) is in the Title. */
export const isInTitle = (state: EditorState): boolean => state.selection.$from.parent.type.name === TITLE_NODE

export const Title = Node.create({
  name: TITLE_NODE,
  content: 'text*',
  marks: '',
  defining: true,
  parseHTML: () => [{ tag: 'h1[data-title]' }],
  renderHTML: () => ['h1', { 'data-title': '', class: 'note-title' }, 0],

  addKeyboardShortcuts() {
    return {
      // Enter in the Title moves to the start of the body. It never splits the Title.
      Enter: ({ editor }) => {
        if (!isInTitle(editor.state)) return false
        const { $from } = editor.state.selection
        return editor.commands.command(({ tr, state }) => {
          const pos = $from.after()
          const next = tr.doc.nodeAt(pos)
          if (!next || next.type.name !== 'paragraph') tr.insert(pos, state.schema.nodes.paragraph!.create())
          tr.setSelection(TextSelection.create(tr.doc, pos + 1))
          return true
        })
      },
      // Backspace at the start of the first body block jumps to the end of the
      // Title instead of merging the two.
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset !== 0 || $from.index(0) !== 1) return false
        return editor.commands.setTextSelection($from.before() - 1)
      },
    }
  },
})
