// Paste flattening in the editor: every HTML paste goes through the note-text
// module's rules and lands as plain paragraphs. The Links plugin then marks the
// URLs in them, so a pasted link is a visible, clickable URL. A File pill
// copied from this Note comes back as the same File; one from another Note is
// dropped.
import { Extension } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { lineToContent, type AttachmentRef } from '../note-text/convert'
import { pastedHtmlToText } from '../note-text/paste'

export const PasteFlattening = Extension.create<{ attachments: () => readonly AttachmentRef[] }>({
  name: 'pasteFlattening',
  addOptions: () => ({ attachments: () => [] }),
  addProseMirrorPlugins() {
    const { options } = this
    return [
      new Plugin({
        key: new PluginKey('pasteFlattening'),
        props: {
          handlePaste: (view, event) => {
            const html = event.clipboardData?.getData('text/html')
            if (!html) return false // plain text pastes as plain text already
            const { schema } = view.state
            const attachments = options.attachments()
            const own = new Set(attachments.map((a) => a.id))
            const paragraphs = pastedHtmlToText(html, (id) => own.has(id))
              .split('\n')
              .filter((line) => line !== '')
              .map((line) => schema.nodeFromJSON({ type: 'paragraph', content: lineToContent(line, attachments) }))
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
