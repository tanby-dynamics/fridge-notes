// Paste flattening in the editor: every HTML paste goes through the note-text
// module's rules and lands as plain paragraphs. The Links plugin then marks the
// URLs in them, so a pasted link is a visible, clickable URL.
import { Extension } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { pastedHtmlToText } from '../note-text/paste'

export const PasteFlattening = Extension.create({
  name: 'pasteFlattening',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('pasteFlattening'),
        props: {
          handlePaste: (view, event) => {
            const html = event.clipboardData?.getData('text/html')
            if (!html) return false // plain text pastes as plain text already
            const { schema } = view.state
            const paragraphs = pastedHtmlToText(html)
              .split('\n')
              .filter((line) => line !== '')
              .map((line) => schema.nodes.paragraph!.create(null, schema.text(line)))
            if (paragraphs.length) {
              // Open at both ends, so the first and last lines join the text around the cursor.
              const slice = new Slice(Fragment.from(paragraphs), 1, 1)
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
            }
            return true
          },
        },
      }),
    ]
  },
})
