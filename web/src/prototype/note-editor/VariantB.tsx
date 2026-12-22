// PROTOTYPE variant B, "Read, then edit": the note opens read-only. Links, Images and Files act on a tap.
// Tap Edit (or tap the text) to edit. The Title is a separate field that looks like the first line.
// Images get an × while editing. Files are block cards. Tall Images are capped at 60% of the screen height.
import { useEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, useEditor, type NodeViewProps } from '@tiptap/react'
import {
  NoteUiProvider, baseExtensions, extLabel, file, formatSize, getAttachment, img, insertFiles, link,
  makeFileNode, makeImageNode, openAttachment, p, seed, storedShape, t, useNoteUi, usePicker, type VariantProps,
} from './shared'

function ImageView({ node, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  const ui = useNoteUi()
  if (!a) return <NodeViewWrapper>missing image</NodeViewWrapper>
  return (
    <NodeViewWrapper className="relative my-3">
      <img
        src={a.url}
        alt={a.name}
        className="block max-h-[60vh] w-full rounded-lg bg-stone-200 object-contain"
        onClick={() => !ui.editing && ui.showLightbox(a.url)}
      />
      {ui.editing && (
        <button
          className="absolute right-2 top-2 h-8 w-8 rounded-full bg-black/70 text-lg leading-none text-white shadow"
          onClick={deleteNode}
          aria-label="Remove image"
        >
          ×
        </button>
      )}
    </NodeViewWrapper>
  )
}

function FileView({ node, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  const ui = useNoteUi()
  if (!a) return <NodeViewWrapper>missing file</NodeViewWrapper>
  return (
    <NodeViewWrapper
      className={`my-3 flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-3 shadow-sm ${ui.editing ? '' : 'active:bg-stone-100'}`}
      onClick={() => !ui.editing && openAttachment(a)}
    >
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-[11px] font-bold text-amber-800">
        {extLabel(a.name)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{a.name}</div>
        <div className="text-xs text-stone-500">{formatSize(a.size)}</div>
      </div>
      {ui.editing ? (
        <button className="h-8 w-8 rounded-full bg-stone-200 text-lg leading-none" onClick={deleteNode} aria-label="Remove file">
          ×
        </button>
      ) : (
        <span className="text-sm text-sky-700">Open</span>
      )}
    </NodeViewWrapper>
  )
}

const content = {
  type: 'doc',
  content: [
    p(t('Guest Wi-Fi details:')),
    file(seed.wifi),
    p(t('Router admin page is '), link('http://192.168.1.1'), t('.')),
    img(seed.wide),
    p(t('Bin night is Tuesday. Council calendar: '), link('https://example.com/waste/collection-calendar-2027-residential-zone-4')),
    img(seed.tall),
    p(t('Firmware backup, just in case:')),
    file(seed.firmware),
  ],
}

export function VariantB({ onState, onEditor }: VariantProps) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('House stuff')
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const editor = useEditor({
    extensions: [...baseExtensions({ placeholder: () => '' }), makeImageNode(ImageView), makeFileNode(FileView, false)],
    content,
    editable: false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
  })
  const picker = usePicker((files, force) => editor && insertFiles(editor, files, force))

  useEffect(() => onEditor(editor), [editor])
  useEffect(() => { editor?.setEditable(editing) }, [editor, editing])
  useEffect(() => {
    if (editor) onState({ mode: editing ? 'editing' : 'reading', ...storedShape(editor, title, editor.getJSON().content ?? []) })
  })
  useEffect(() => {
    const el = titleRef.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
  }, [title, editing])

  // Reading: a tap on a Link opens it; a tap on plain text starts editing at that spot.
  const onBodyClick = (e: React.MouseEvent) => {
    if (!editor) return
    const a = (e.target as HTMLElement).closest('a')
    if (a) {
      e.preventDefault()
      if (!editing) window.open(a.href, '_blank', 'noopener')
      return
    }
    if (!editing && !(e.target as HTMLElement).closest('[data-node-view-wrapper]')) {
      const pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })
      setEditing(true)
      setTimeout(() => editor.chain().focus(pos?.pos ?? 'end').run())
    }
  }

  return (
    <NoteUiProvider editing={editing}>
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-stone-50/95 backdrop-blur">
        <div className="mx-auto flex max-w-prose items-center justify-between px-4 py-2">
          <span className="text-sm text-stone-500">‹ Notes</span>
          <button
            className={`rounded-full px-4 py-1 text-sm font-semibold ${editing ? 'bg-sky-600 text-white' : 'bg-stone-200'}`}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? 'Done' : 'Edit'}
          </button>
        </div>
        {editing && (
          <div className="mx-auto flex max-w-prose gap-2 px-4 pb-2">
            <button className="rounded-lg bg-white px-3 py-1.5 text-sm shadow-sm ring-1 ring-stone-200" onMouseDown={(e) => e.preventDefault()} onClick={picker.pickImage}>
              + Photo
            </button>
            <button className="rounded-lg bg-white px-3 py-1.5 text-sm shadow-sm ring-1 ring-stone-200" onMouseDown={(e) => e.preventDefault()} onClick={picker.pickFile}>
              + File
            </button>
          </div>
        )}
      </header>
      {picker.inputs}

      <div className="mx-auto max-w-prose px-4 pb-40 pt-4">
        {editing ? (
          <textarea
            ref={titleRef}
            rows={1}
            value={title}
            placeholder="Title"
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                editor?.commands.focus('start')
              }
            }}
            className="note-title block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-stone-400"
          />
        ) : (
          <h1 className="note-title" onClick={() => setEditing(true)}>
            {title.trim() || <span className="text-stone-400">22 Dec 2026</span>}
          </h1>
        )}
        <div onClick={onBodyClick}>
          <EditorContent editor={editor} />
        </div>
      </div>
    </NoteUiProvider>
  )
}
