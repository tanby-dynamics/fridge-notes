// Images in the editor (prototype variant D, "Capped, Show all expands"): the
// `image` block node. An Image fills the width; its height is capped at 60svh,
// and a taller one fades out at the bottom with Show all ↓ / Show less ↑.
// Whether it's expanded is view state only, so every Image starts capped.
import { Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { createContext, useContext, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { attachmentUrl } from '../api/attachments'
import { KINDS } from '../attachment-kinds'
import { AttachmentsContext } from './attachments-context'
import { NoteImage } from './NoteImage'

/**
 * The cap on an Image's height. The frame's max-height and the probe that
 * says whether an Image is tall both use it, so they can't disagree (svh,
 * unlike innerHeight, doesn't move as a phone's toolbars show and hide).
 */
const CAP = '60svh'

/** What View does with an Image: the editor provides the full-screen strip (#29). */
export const ImageViewContext = createContext<(attachmentId: number) => void>(() => {})

function ImageView({ node, selected, deleteNode }: NodeViewProps) {
  const id = Number(node.attrs.attachmentId)
  const attachment = useContext(AttachmentsContext).get(id)
  const view = useContext(ImageViewContext)
  const name = attachment?.filename ?? KINDS.image.name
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
  // The original, not the display variant the Note shows.
  const download = () => {
    const a = document.createElement('a')
    a.href = attachmentUrl(id)
    a.download = attachment?.filename ?? ''
    a.click()
  }

  return (
    <NodeViewWrapper className="relative my-3" data-testid="image" data-selected={selected ? 'true' : 'false'}>
      <div aria-hidden ref={probe} className="pointer-events-none invisible absolute top-0 w-0" style={{ height: CAP }} />
      <div
        data-image-frame=""
        className={`relative overflow-hidden rounded-lg ${selected ? 'ring-4 ring-sky-500' : ''} ${loaded ? '' : `bg-stone-100 dark:bg-stone-800 ${sized ? '' : 'min-h-24'}`}`}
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
          } rounded-full bg-white/90 px-4 py-1 text-sm shadow ring-1 ring-stone-300 dark:bg-stone-900/90 dark:ring-stone-700`}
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
            className="rounded-full bg-white/90 px-3 py-1 text-sm shadow dark:bg-stone-900/90"
            onMouseDown={keepSelection}
            onClick={() => view(id)}
          >
            View
          </button>
          <button
            type="button"
            aria-label={`Download ${name}`}
            className="rounded-full bg-white/90 px-3 py-1 text-sm shadow dark:bg-stone-900/90"
            onMouseDown={keepSelection}
            onClick={download}
          >
            Download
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

/** An Image: a block on a line of its own (ADR 0003). It holds only its Attachment's id. */
export const ImageNode = Node.create({
  name: KINDS.image.node,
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
