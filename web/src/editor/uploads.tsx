// Uploads in progress in the editor: their state (filename, progress, why one
// failed), the `attachmentUpload` placeholder that shows it at the cursor, and
// insertUploads, which starts them. A finished upload takes its placeholder's
// place by its kind (place.ts). The placeholder is an atom that holds only
// the upload's id.
import type { Attachment, AttachmentKind } from '@fridge-notes/shared'
import { Node, type Editor } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { useSyncExternalStore } from 'react'
import { uploadAttachment } from '../api/attachments'
import { UPLOAD_NODE } from '../note-text/convert'
import { filePillClass } from './FilePill'
import { placeAttachment } from './place'
import { isInTitle } from './title'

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
  /** The Note's id, which uploads wait for while the new Note is still being made (PendingNote's id). */
  noteId: Promise<number>
  /** Called with each Attachment as its upload completes, before its pill goes in. */
  onUploaded: (attachment: Attachment) => void
}

/**
 * Uploads files at the cursor, each as the kind given (the Insert menu's choice,
 * or by type for paste and drop). Each gets a placeholder showing its
 * progress, which becomes the File's pill or the Image when the upload
 * completes, or shows why it failed.
 */
export function insertUploads(
  editor: Editor,
  files: readonly File[],
  { noteId, onUploaded }: UploadTarget,
  kind: AttachmentKind | ((file: File) => AttachmentKind) = 'file',
) {
  if (!files.length) return
  // The Title takes text only: an upload asked for there goes at the end of the body.
  if (isInTitle(editor.state)) editor.commands.focus('end')
  for (const file of files) {
    const fileKind = typeof kind === 'function' ? kind(file) : kind
    const uploadId = `upload-${nextUpload++}`
    setUpload(uploadId, { filename: file.name, progress: 0 })
    editor.chain().focus().insertContent({ type: UPLOAD_NODE, attrs: { uploadId } }).run()
    const progress = (fraction: number) => setUpload(uploadId, { filename: file.name, progress: fraction })
    noteId.then((id) => uploadAttachment(id, file, fileKind, progress)).then(
      (attachment) => {
        onUploaded(attachment)
        setUpload(uploadId, undefined)
        const pos = findUpload(editor, uploadId)
        // Removed while it uploaded: the Attachment is kept all the same.
        if (pos === undefined || editor.isDestroyed) return
        placeAttachment(editor, pos, attachment)
      },
      (err: unknown) => {
        setUpload(uploadId, { filename: file.name, progress: 0, error: err instanceof Error ? err.message : String(err) })
      },
    )
  }
}

function UploadView({ node, deleteNode }: NodeViewProps) {
  const state = useUpload(String(node.attrs.uploadId))
  return (
    <NodeViewWrapper
      as="span"
      role="status"
      data-testid="file-upload"
      className={filePillClass(state?.error ? 'failed' : 'uploading')}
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

/** An upload in progress. It isn't stored: the conversion leaves it out. */
export const UploadNode = Node.create({
  name: UPLOAD_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes: () => ({ uploadId: { default: null } }),
  parseHTML: () => [],
  renderHTML: () => ['span', { 'data-upload': '' }],
  addNodeView: () => ReactNodeViewRenderer(UploadView, { as: 'span' }),
})
