// Files in the editor: the inline `file` node (a pill), the `fileUpload`
// placeholder that stands at the cursor while a file uploads, and paste and
// drop of files. Both nodes are atoms that hold only an id; everything shown
// comes from the Note's Attachment list or the upload's progress.
import { Extension, Node, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { createContext, useContext, useSyncExternalStore } from 'react'
import { attachmentUrl, uploadAttachment, type Attachment } from '../api/attachments'
import { FILE_NODE, UPLOAD_NODE } from '../note-text/convert'
import { extLabel, formatSize, opensInBrowser } from './file-labels'

/** The Note's complete Attachments, by id, for the node views. */
export const AttachmentsContext = createContext<ReadonlyMap<number, Attachment>>(new Map())

// ---- Uploads in progress -------------------------------------------------

interface UploadState {
  filename: string
  /** 0 to 1. */
  progress: number
  error?: string
}

const uploads = new Map<string, UploadState>()
const listeners = new Set<() => void>()
let nextUpload = 1

function setUpload(id: string, state: UploadState | undefined) {
  if (state) uploads.set(id, state)
  else uploads.delete(id)
  for (const l of listeners) l()
}

function useUpload(id: string): UploadState | undefined {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => uploads.get(id),
  )
}

/** Where the upload placeholder with this id is now, if it's still in the document. */
function findUpload(editor: Editor, uploadId: string): number | undefined {
  let found: number | undefined
  editor.state.doc.descendants((node, pos) => {
    if (found !== undefined) return false
    if (node.type.name === UPLOAD_NODE && node.attrs.uploadId === uploadId) found = pos
    return true
  })
  return found
}

export interface UploadTarget {
  /** A promise while ✎ New's Note is still being made: uploads wait for it. */
  noteId: number | Promise<number>
  /** Called with each Attachment as its upload completes, before its pill goes in. */
  onUploaded: (attachment: Attachment) => void
}

/**
 * Uploads files as Files at the cursor. Each gets a placeholder showing its
 * progress, which becomes the File's pill when the upload completes, or shows
 * why it failed.
 */
export function insertFiles(editor: Editor, files: readonly File[], { noteId, onUploaded }: UploadTarget) {
  if (!files.length) return
  // The Title takes text only: an upload asked for there goes at the end of the body.
  if (editor.state.selection.$from.parent.type.name === 'title') editor.commands.focus('end')
  for (const file of files) {
    const uploadId = `upload-${nextUpload++}`
    setUpload(uploadId, { filename: file.name, progress: 0 })
    editor.chain().focus().insertContent({ type: UPLOAD_NODE, attrs: { uploadId } }).run()
    const progress = (fraction: number) => setUpload(uploadId, { filename: file.name, progress: fraction })
    Promise.resolve(noteId).then((id) => uploadAttachment(id, file, 'file', progress)).then(
      (attachment) => {
        onUploaded(attachment)
        setUpload(uploadId, undefined)
        const pos = findUpload(editor, uploadId)
        // Removed while it uploaded: the Attachment is kept all the same.
        if (pos === undefined || editor.isDestroyed) return
        editor
          .chain()
          .insertContentAt({ from: pos, to: pos + 1 }, { type: FILE_NODE, attrs: { attachmentId: attachment.id } })
          .run()
      },
      (err: unknown) => {
        setUpload(uploadId, { filename: file.name, progress: 0, error: err instanceof Error ? err.message : String(err) })
      },
    )
  }
}

// ---- Nodes ------------------------------------------------------------------

function FileView({ node, selected, deleteNode }: NodeViewProps) {
  const id = Number(node.attrs.attachmentId)
  const attachment = useContext(AttachmentsContext).get(id)
  const name = attachment?.filename ?? 'File'
  const open = () => {
    if (!attachment) return
    const a = document.createElement('a')
    a.href = attachmentUrl(id)
    if (opensInBrowser(attachment.mimeType)) {
      a.target = '_blank'
      a.rel = 'noopener'
    } else a.download = attachment.filename
    a.click()
  }
  return (
    <NodeViewWrapper
      as="span"
      data-testid="file-pill"
      className={`mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 align-baseline text-sm ${
        selected ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-500' : 'border-stone-300 bg-stone-100'
      }`}
    >
      <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white">{extLabel(name)}</span>
      <span className="truncate">{name}</span>
      {attachment && <span className="whitespace-nowrap text-stone-500">{formatSize(attachment.size)}</span>}
      {selected && (
        <>
          <button type="button" className="rounded-full bg-sky-600 px-2 text-white" onClick={open}>
            Open
          </button>
          <button
            type="button"
            aria-label={`Remove ${name} from the note`}
            className="rounded-full bg-red-600 px-2 text-white"
            onClick={deleteNode}
          >
            ×
          </button>
        </>
      )}
    </NodeViewWrapper>
  )
}

function UploadView({ node, deleteNode }: NodeViewProps) {
  const state = useUpload(String(node.attrs.uploadId))
  return (
    <NodeViewWrapper
      as="span"
      role="status"
      data-testid="file-upload"
      className={`mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 align-baseline text-sm ${
        state?.error ? 'border-red-300 bg-red-50 text-red-800' : 'border-stone-300 bg-stone-50 text-stone-600'
      }`}
    >
      <span className="truncate">{state?.filename ?? 'Upload'}</span>
      {state?.error ? (
        <>
          <span>{state.error}</span>
          <button type="button" aria-label="Dismiss" className="rounded-full bg-red-600 px-2 text-white" onClick={deleteNode}>
            ×
          </button>
        </>
      ) : (
        <span className="whitespace-nowrap">{state ? `${Math.round(state.progress * 100)}%` : ''}</span>
      )}
    </NodeViewWrapper>
  )
}

const inlineAtom = { group: 'inline', inline: true, atom: true, selectable: true, draggable: false } as const

/** A File: inline, so it can sit anywhere in a line (ADR 0003). */
export const FileNode = Node.create({
  name: FILE_NODE,
  ...inlineAtom,
  addAttributes: () => ({
    attachmentId: {
      default: null,
      parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-attachment-id')),
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-attachment-id': attrs.attachmentId }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-file][data-attachment-id]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-file': '' }],
  addNodeView: () => ReactNodeViewRenderer(FileView, { as: 'span' }),
})

/** An upload in progress. It isn't stored: the conversion leaves it out. */
export const UploadNode = Node.create({
  name: UPLOAD_NODE,
  ...inlineAtom,
  selectable: false,
  addAttributes: () => ({ uploadId: { default: null } }),
  parseHTML: () => [],
  renderHTML: () => ['span', { 'data-upload': '' }],
  addNodeView: () => ReactNodeViewRenderer(UploadView, { as: 'span' }),
})

// ---- Paste and drop ---------------------------------------------------------

/** Raster images become Images (#27); everything else, SVG included, is a File. */
const RASTER = /^image\/(png|jpeg|gif|webp|avif)$/i

export const FilePasteAndDrop = Extension.create<{ target: () => UploadTarget }>({
  name: 'filePasteAndDrop',
  // Ahead of paste flattening, so a paste that carries files is ours.
  priority: 1000,
  addOptions: () => ({ target: () => ({ noteId: 0, onUploaded: () => {} }) }),
  addProseMirrorPlugins() {
    const { editor, options } = this
    const take = (files: File[]) => {
      // Images come with #27; until then a pasted or dropped raster image is left out.
      insertFiles(
        editor,
        files.filter((f) => !RASTER.test(f.type)),
        options.target(),
      )
    }
    return [
      new Plugin({
        key: new PluginKey('filePasteAndDrop'),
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
