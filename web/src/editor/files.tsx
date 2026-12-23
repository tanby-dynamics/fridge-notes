// Files in the editor: the inline `file` node, a File's pill. It's an atom
// that holds only its Attachment's id; what it shows comes from the Note's
// Attachment list.
import { Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { useContext } from 'react'
import { openAttachmentProps } from '../api/attachments'
import { KINDS } from '../attachment-kinds'
import { AttachmentsContext } from './attachments-context'
import { FilePillLabel, filePillClass } from './FilePill'

function FileView({ node, selected, deleteNode }: NodeViewProps) {
  const id = Number(node.attrs.attachmentId)
  const attachment = useContext(AttachmentsContext).get(id)
  const name = attachment?.filename ?? KINDS.file.name
  const open = () => {
    if (!attachment) return
    const a = document.createElement('a')
    Object.assign(a, openAttachmentProps(attachment))
    a.click()
  }
  return (
    <NodeViewWrapper
      as="span"
      data-testid="file-pill"
      className={filePillClass(selected ? 'selected' : 'shown')}
    >
      <FilePillLabel name={name} size={attachment?.size} />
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

/** A File: inline, so it can sit anywhere in a line (ADR 0003). */
export const FileNode = Node.create({
  name: KINDS.file.node,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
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
