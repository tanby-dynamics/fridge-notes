// PROTOTYPE variant C, "First line is the Title": no Title field at all. The first paragraph is styled
// as the Title and split out on save. An accessory bar sits above the keyboard. Tapping an Image or File
// opens an action sheet. Links open on a tap only while the keyboard is down (the editor isn't focused).
import { useEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, useEditor, type NodeViewProps } from '@tiptap/react'
import {
  NoteUiProvider, baseExtensions, file, formatSize, getAttachment, img, insertFiles, link,
  makeFileNode, makeImageNode, openAttachment, p, seed, storedShape, t, useNoteUi, usePicker, type VariantProps,
} from './shared'

function ImageView({ node, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  const ui = useNoteUi()
  if (!a) return <NodeViewWrapper>missing image</NodeViewWrapper>
  return (
    <NodeViewWrapper className="my-3">
      <img
        src={a.url}
        alt={a.name}
        className="block h-auto w-full rounded-lg"
        onClick={() =>
          ui.showSheet(a.name, [
            { label: 'View full screen', onClick: () => ui.showLightbox(a.url) },
            { label: 'Delete image', onClick: deleteNode, danger: true },
          ])
        }
      />
    </NodeViewWrapper>
  )
}

function FileView({ node, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  const ui = useNoteUi()
  if (!a) return <NodeViewWrapper as="span">missing file</NodeViewWrapper>
  return (
    <NodeViewWrapper
      as="span"
      className="cursor-pointer text-sky-700 underline decoration-dashed underline-offset-4"
      onClick={() =>
        ui.showSheet(`${a.name} · ${formatSize(a.size)}`, [
          { label: 'Open', onClick: () => openAttachment(a) },
          { label: 'Remove from note', onClick: deleteNode, danger: true },
        ])
      }
    >
      📎 {a.name} <span className="text-stone-500 no-underline">({formatSize(a.size)})</span>
    </NodeViewWrapper>
  )
}

const content = {
  type: 'doc',
  content: [
    p(t('House stuff')),
    p(t('Guest Wi-Fi details are in '), file(seed.wifi), t(' and the router admin page is '), link('http://192.168.1.1'), t('.')),
    img(seed.wide),
    p(t('Bin night is Tuesday. Council calendar: '), link('https://example.com/waste/collection-calendar-2027-residential-zone-4')),
    img(seed.tall),
    p(t('Firmware backup, just in case: '), file(seed.firmware)),
  ],
}

/** Distance between the bottom of the visual viewport and the layout viewport: the on-screen keyboard. */
function useKeyboardInset() {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop))
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return inset
}

export function VariantC({ onState, onEditor }: VariantProps) {
  const editor = useEditor({
    extensions: [
      ...baseExtensions({ placeholder: ({ pos }) => (pos === 0 ? 'Title' : '') }),
      makeImageNode(ImageView),
      makeFileNode(FileView, true),
    ],
    content,
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
  })
  const picker = usePicker((files, force) => editor && insertFiles(editor, files, force))
  const keyboard = useKeyboardInset()
  const focusedAtPointerDown = useRef(false)

  useEffect(() => onEditor(editor), [editor])
  useEffect(() => {
    if (!editor) return
    const [first, ...rest] = editor.getJSON().content ?? []
    const isTitle = first?.type === 'paragraph'
    onState(storedShape(editor, isTitle ? editor.state.doc.firstChild!.textContent : null, isTitle ? rest : [first, ...rest]))
  })

  const focused = editor?.isFocused ?? false

  return (
    <NoteUiProvider editing>
      <div
        className="variant-c mx-auto max-w-prose px-4 pb-48 pt-6"
        onPointerDownCapture={() => (focusedAtPointerDown.current = editor?.isFocused ?? false)}
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest('a')
          if (!a) return
          e.preventDefault()
          if (!focusedAtPointerDown.current) window.open(a.href, '_blank', 'noopener')
        }}
      >
        <div className="mb-2 text-xs text-stone-400">
          {focused ? 'Editing: tapping a link places the cursor' : 'Keyboard down: tapping a link opens it'}
        </div>
        <EditorContent editor={editor} />
      </div>

      {picker.inputs}
      <div
        className="fixed inset-x-0 z-40 border-t border-stone-200 bg-stone-100/95 backdrop-blur"
        style={{ bottom: keyboard > 0 ? keyboard : 56 }}
      >
        <div className="mx-auto flex max-w-prose items-center gap-1 px-2 py-1.5">
          <button className="rounded-lg px-3 py-2 text-sm" onMouseDown={(e) => e.preventDefault()} onClick={picker.pickImage}>
            🖼 Photo
          </button>
          <button className="rounded-lg px-3 py-2 text-sm" onMouseDown={(e) => e.preventDefault()} onClick={picker.pickFile}>
            📎 File
          </button>
          <span className="flex-1" />
          {focused && (
            <button className="rounded-lg px-3 py-2 text-sm font-semibold text-sky-700" onClick={() => editor?.commands.blur()}>
              Done
            </button>
          )}
        </div>
      </div>
    </NoteUiProvider>
  )
}
