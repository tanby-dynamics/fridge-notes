// PROTOTYPE variant A, "One document": the Title is the first node of the ProseMirror document
// (split out on save). Tap an Image or File to select it, then act on chips. A "+" button inserts attachments.
// When the cursor is in a Link, a pill at the top offers "Open".
import { useEffect, useState } from 'react'
import { Node } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { EditorContent, NodeViewWrapper, useEditor, type NodeViewProps } from '@tiptap/react'
import {
  NoteUiProvider, baseExtensions, extLabel, file, formatSize, getAttachment, img, insertFiles, link,
  makeFileNode, makeImageNode, openAttachment, p, seed, storedShape, t, useNoteUi, usePicker, type VariantProps,
} from './shared'

export const Title = Node.create({
  name: 'title',
  content: 'text*',
  marks: '',
  defining: true,
  parseHTML: () => [{ tag: 'h1[data-title]' }],
  renderHTML: () => ['h1', { 'data-title': '', class: 'note-title' }, 0],
  addKeyboardShortcuts() {
    return {
      // Enter in the Title moves to the body; it never splits the Title.
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection
        if ($from.parent.type.name !== 'title') return false
        return editor.commands.command(({ tr, state }) => {
          const pos = $from.after()
          const next = tr.doc.nodeAt(pos)
          if (!next || next.type.name !== 'paragraph') tr.insert(pos, state.schema.nodes.paragraph.create())
          tr.setSelection(TextSelection.create(tr.doc, pos + 1))
          return true
        })
      },
      // Backspace at the start of the body jumps into the Title instead of merging into it.
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset !== 0 || $from.index(0) !== 1) return false
        return editor.commands.setTextSelection($from.before() - 1)
      },
    }
  },
})

function ImageView({ node, selected, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  const ui = useNoteUi()
  if (!a) return <NodeViewWrapper>missing image</NodeViewWrapper>
  return (
    <NodeViewWrapper className="relative my-3">
      <img src={a.url} alt={a.name} className={`block h-auto w-full rounded-lg ${selected ? 'ring-4 ring-sky-500' : ''}`} />
      {selected && (
        <div className="absolute right-2 top-2 flex gap-2">
          <button className="rounded-full bg-white/90 px-3 py-1 text-sm shadow" onClick={() => ui.showLightbox(a.url)}>
            View
          </button>
          <button className="rounded-full bg-red-600 px-3 py-1 text-sm text-white shadow" onClick={deleteNode}>
            Delete
          </button>
        </div>
      )}
    </NodeViewWrapper>
  )
}

export function FileView({ node, selected, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  if (!a) return <NodeViewWrapper as="span">missing file</NodeViewWrapper>
  return (
    <NodeViewWrapper
      as="span"
      className={`mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 align-baseline text-sm ${
        selected ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-500' : 'border-stone-300 bg-stone-100'
      }`}
    >
      <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white">{extLabel(a.name)}</span>
      <span className="truncate">{a.name}</span>
      <span className="whitespace-nowrap text-stone-500">{formatSize(a.size)}</span>
      {selected && (
        <>
          <button className="rounded-full bg-sky-600 px-2 text-white" onClick={() => openAttachment(a)}>
            Open
          </button>
          <button className="rounded-full bg-red-600 px-2 text-white" onClick={deleteNode}>
            ×
          </button>
        </>
      )}
    </NodeViewWrapper>
  )
}

const content = {
  type: 'doc',
  content: [
    { type: 'title', content: [t('House stuff')] },
    p(t('Guest Wi-Fi details are in '), file(seed.wifi), t(' and the router admin page is '), link('http://192.168.1.1'), t('.')),
    img(seed.wide),
    p(t('Bin night is Tuesday. Council calendar: '), link('https://example.com/waste/collection-calendar-2027-residential-zone-4')),
    img(seed.tall),
    p(t('Firmware backup, just in case: '), file(seed.firmware)),
  ],
}

export function VariantA({ onState, onEditor }: VariantProps) {
  const [menu, setMenu] = useState(false)
  const editor = useEditor({
    extensions: [
      ...baseExtensions({ documentContent: 'title block+', placeholder: ({ node }) => (node.type.name === 'title' ? 'Title' : '') }),
      Title,
      makeImageNode(ImageView),
      makeFileNode(FileView, true),
    ],
    content,
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
  })
  const picker = usePicker((files, force) => editor && insertFiles(editor, files, force))

  useEffect(() => onEditor(editor), [editor])
  useEffect(() => {
    if (!editor) return
    const [first, ...rest] = editor.getJSON().content ?? []
    onState(storedShape(editor, first ? editor.state.doc.firstChild!.textContent : null, rest))
  })

  const href = editor?.isActive('link') ? (editor.getAttributes('link').href as string) : null

  return (
    <NoteUiProvider editing>
      <div className="mx-auto max-w-prose px-4 pb-40 pt-6">
        <div className="mb-2 text-xs text-stone-400">Notes · edited just now</div>
        <EditorContent editor={editor} />
      </div>

      {href && (
        <div className="fixed inset-x-3 top-3 z-40 flex items-center gap-2 rounded-full bg-stone-900 px-4 py-2 text-sm text-white shadow-lg">
          <span className="min-w-0 flex-1 truncate">🔗 {href}</span>
          <a href={href} target="_blank" rel="noopener noreferrer" className="rounded-full bg-sky-500 px-3 py-0.5 font-semibold">
            Open
          </a>
        </div>
      )}

      {picker.inputs}
      <div className="fixed bottom-16 right-4 z-40 flex flex-col items-end gap-2">
        {menu && (
          <div className="overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200">
            <button className="block w-full px-5 py-3 text-left" onClick={() => (setMenu(false), picker.pickImage())}>
              🖼 Photo
            </button>
            <button className="block w-full border-t px-5 py-3 text-left" onClick={() => (setMenu(false), picker.pickFile())}>
              📎 File
            </button>
          </div>
        )}
        <button
          className="h-14 w-14 rounded-full bg-sky-600 text-3xl leading-none text-white shadow-xl"
          onMouseDown={(e) => e.preventDefault() /* keep the cursor where it is */}
          onClick={() => setMenu((m) => !m)}
        >
          {menu ? '×' : '+'}
        </button>
      </div>
    </NoteUiProvider>
  )
}
