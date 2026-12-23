// Paste flattening in the editor: every HTML paste goes through the note-text
// module's rules and lands as plain paragraphs. The Links plugin then marks the
// URLs in them, so a pasted link is a visible, clickable URL. A File pill or an
// Image copied from this Note comes back as the same Attachment; one from another
// Note is dropped.
import { ownAttachments } from '@fridge-notes/shared'
import { Extension } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { lineToBlocks, type AttachmentRef } from '../note-text/convert'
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
            const blocks = pastedHtmlToText(html, ownAttachments(attachments))
              .split('\n')
              .filter((line) => line !== '')
              .flatMap((line) => lineToBlocks(line, attachments))
              .map((block) => schema.nodeFromJSON(block))
            if (blocks.length) {
              // Open at paragraph ends, so the first and last lines join the
              // text around the cursor. An Image is a block and can't be open.
              const open = (node: (typeof blocks)[number]) => (node.isTextblock ? 1 : 0)
              const slice = new Slice(Fragment.from(blocks), open(blocks[0]!), open(blocks[blocks.length - 1]!))
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
            }
            return true
          },
        },
      }),
    ]
  },
})
