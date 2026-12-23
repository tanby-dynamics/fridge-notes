// Paste and drop of files into the editor: each becomes an upload at the
// cursor (or where it was dropped), as an Image or a File by its type.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { pastedFileKind } from '../note-text/paste'
import { insertUploads, type UploadTarget } from './uploads'

/**
 * Paste and drop of files, by type: a raster image is an Image, anything else
 * a File (pastedFileKind in the note-text module).
 */
export const UploadPasteAndDrop = Extension.create<{ target: () => UploadTarget }>({
  name: 'uploadPasteAndDrop',
  // Ahead of paste flattening, so a paste that carries files is ours.
  priority: 1000,
  addOptions: () => ({ target: () => ({ noteId: Promise.resolve(0), onUploaded: () => {} }) }),
  addProseMirrorPlugins() {
    const { editor, options } = this
    const take = (files: File[]) => insertUploads(editor, files, options.target(), pastedFileKind)
    return [
      new Plugin({
        key: new PluginKey('uploadPasteAndDrop'),
        props: {
          handlePaste: (_view, event) => {
            const files = Array.from(event.clipboardData?.files ?? [])
            if (!files.length) return false
            take(files)
            return true
          },
          handleDrop: (view, event) => {
            const files = Array.from(event.dataTransfer?.files ?? [])
            if (!files.length) return false
            event.preventDefault()
            const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (pos) editor.commands.setTextSelection(pos.pos)
            take(files)
            return true
          },
        },
      }),
    ]
  },
})
