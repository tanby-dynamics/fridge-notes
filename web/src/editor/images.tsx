// Images in the editor (prototype variant D, "Capped, Show all expands"): the
// `image` block node. An Image fills the width; its height is capped at 60svh,
// and a taller one fades out at the bottom with Show all ↓ / Show less ↑.
// Whether it's expanded is view state only, so every Image starts capped.
import { Node, type Editor } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { createContext, useContext, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { attachmentUrl } from '../api/attachments'
import { IMAGE_NODE } from '../note-text/convert'
import { AttachmentsContext } from './attachments-context'
import { NoteImage } from './NoteImage'

/**
 * The cap on an Image's height. The frame's max-height and the probe that
 * says whether an Image is tall both use it, so they can't disagree (svh,
 * unlike innerHeight, doesn't move as a phone's toolbars show and hide).
 */
const CAP = '60svh'

/**
 * What View does with an Image. The full-screen strip (#29) provides its own;
 * until then View opens the original in a new tab.
 */
export const ImageViewContext = createContext<(attachmentId: number) => void>((id) => {
  window.open(attachmentUrl(id), '_blank', 'noopener')
})

function ImageView({ node, selected, deleteNode }: NodeViewProps) {
  const id = Number(node.attrs.attachmentId)
  const attachment = useContext(AttachmentsContext).get(id)
  const view = useContext(ImageViewContext)
  const name = attachment?.filename ?? 'Image'
  // Without a recorded size (the server couldn't read it), a placeholder height stands in.
  const sized = !!attachment?.width && !!attachment?.height
  const [expanded, setExpanded] = useState(false)
  const [tall, setTall] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const img = useRef<HTMLImageElement>(null)
  const probe = useRef<HTMLDivElement>(null)

  // Tall means taller than the cap: the Image's own height against a probe
  // that is exactly the cap's height, both watched as they resize.
  useLayoutEffect(() => {
    const image = img.current
    const cap = probe.current
    if (!image || !cap) return
    const check = () => setTall(image.offsetHeight > cap.offsetHeight + 1)
    const observer = new ResizeObserver(check)
    observer.observe(image)
    observer.observe(cap)
    return () => observer.disconnect()
  }, [])

  const capped = !expanded
  // Keep the editor's selection where it is when a button over the Image is pressed.
  const keepSelection = (e: MouseEvent) => e.preventDefault()

  return (
    <NodeViewWrapper className="relative my-3" data-testid="image" data-selected={selected ? 'true' : 'false'}>
      <div aria-hidden ref={probe} className="pointer-events-none invisible absolute top-0 w-0" style={{ height: CAP }} />
      <div
        data-image-frame=""
        className={`relative overflow-hidden rounded-lg ${selected ? 'ring-4 ring-sky-500' : ''} ${loaded ? '' : `bg-stone-100 ${sized ? '' : 'min-h-24'}`}`}
        style={capped ? { maxHeight: CAP } : undefined}
      >
        <NoteImage
          ref={img}
          attachmentId={id}
          name={name}
          // The recorded size reserves the Image's space (with h-auto, its
          // aspect ratio) before it loads, so nothing below it jumps.
          width={attachment?.width ?? undefined}
          height={attachment?.height ?? undefined}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(true)}
        />
        {capped && tall && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent" />
        )}
      </div>
      {tall && (
        <button
          type="button"
          className={`${
            expanded ? 'mx-auto mt-1 block' : 'absolute bottom-2 left-1/2 -translate-x-1/2'
          } rounded-full bg-white/90 px-4 py-1 text-sm shadow ring-1 ring-stone-300`}
          onMouseDown={keepSelection}
          onClick={() => setExpanded((x) => !x)}
        >
          {expanded ? 'Show less ↑' : 'Show all ↓'}
        </button>
      )}
      {selected && (
        <div className="absolute right-2 top-2 z-10 flex gap-2">
          <button
            type="button"
            className="rounded-full bg-white/90 px-3 py-1 text-sm shadow"
            onMouseDown={keepSelection}
            onClick={() => view(id)}
          >
            View
          </button>
          <button
            type="button"
            aria-label={`Remove ${name} from the note`}
            // Only the reference goes: the Attachment stays until its Note is deleted.
            className="rounded-full bg-red-600 px-3 py-1 text-sm text-white shadow"
            onMouseDown={keepSelection}
            onClick={deleteNode}
          >
            Remove
          </button>
        </div>
      )}
    </NodeViewWrapper>
  )
}

/**
 * Puts an Image in place of the upload placeholder at `pos`. An Image is a
 * block, on its own line, so the placeholder's paragraph is split around it:
 * text before and after stays as paragraphs either side, and an empty one is
 * dropped. A paragraph stays after an Image that ends the Note, so there's
 * somewhere to keep writing.
 */
export function placeImage(editor: Editor, pos: number, attachmentId: number) {
  editor.commands.command(({ tr, state }) => {
    const $pos = tr.doc.resolve(pos)
    const paragraph = $pos.parent
    const before = paragraph.content.cut(0, $pos.parentOffset)
    const after = paragraph.content.cut($pos.parentOffset + 1)
    const isLast = $pos.after() === tr.doc.content.size
    const blocks = [
      ...(before.size ? [paragraph.type.create(paragraph.attrs, before)] : []),
      state.schema.nodes[IMAGE_NODE]!.create({ attachmentId }),
      ...(after.size || isLast ? [paragraph.type.create(paragraph.attrs, after)] : []),
    ]
    tr.replaceWith($pos.before(), $pos.after(), blocks)
    return true
  })
}

/** An Image: a block on a line of its own (ADR 0003). It holds only its Attachment's id. */
export const ImageNode = Node.create({
  name: IMAGE_NODE,
  group: 'block',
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
  // Only this app's own Images parse; an <img> pasted from a web page never does.
  parseHTML: () => [{ tag: 'img[data-attachment-id]' }],
  renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
  addNodeView: () => ReactNodeViewRenderer(ImageView),
})
