// Headings in the editor (note-text/headings.ts). A heading is an ordinary
// paragraph, hashes and all; a decoration sets its line larger and tells
// screen readers it's a heading. Nothing about it is in the document, so it
// follows the text as it's typed and never affects what's stored or copied.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { headingClass, headingLevel, outlineLevel } from '../note-text/headings'

export const Headings = Extension.create({
  name: 'headings',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('headings'),
        props: {
          decorations({ doc }) {
            const headings: Decoration[] = []
            doc.forEach((block, offset) => {
              // A list item's line starts with its marker, so it's never a heading.
              if (block.type.name !== 'paragraph' || block.attrs.listMarker || !block.firstChild?.isText) return
              const level = headingLevel(block.firstChild.text ?? '')
              if (!level) return
              headings.push(
                Decoration.node(offset, offset + block.nodeSize, {
                  class: headingClass(level),
                  role: 'heading',
                  'aria-level': String(outlineLevel(level)),
                }),
              )
            })
            return DecorationSet.create(doc, headings)
          },
        },
      }),
    ]
  },
})
