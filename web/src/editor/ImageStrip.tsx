// The full-screen View (prototype viewer 3, "Scrolling strip"): every Image of
// a Note, in Note order, one under another at full width with no cap, opened
// at the one that was tapped. Zoom is the browser's own pinch-zoom.
//
// Opening the strip pushes a history entry, so the phone's Back closes it;
// Done goes back too, taking that entry off again.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { attachmentUrl, imageUrl, type Attachment } from '../api/attachments'

/** Marks the history entry the open strip pushed. */
const STRIP_STATE = { imageStrip: true }

/**
 * The strip and the means to open it. `open` pushes the history entry itself,
 * from the tap's event handler: an effect would push it twice under StrictMode.
 */
export function useImageStrip(): { open: (images: Attachment[], start: number) => void; strip: ReactNode } {
  const [shown, setShown] = useState<{ images: Attachment[]; start: number } | null>(null)
  const open = useCallback((images: Attachment[], start: number) => {
    if (images.length === 0) return
    history.pushState(STRIP_STATE, '')
    setShown({ images, start })
  }, [])
  const close = useCallback(() => setShown(null), [])
  return { open, strip: shown && <ImageStrip images={shown.images} start={shown.start} onClosed={close} /> }
}

interface ImageStripProps {
  /** The Note's Images, in Note order. */
  images: readonly Attachment[]
  /** The index of the Image to open at. */
  start: number
  /** Called once Back, Done or Escape has taken the strip's history entry off. */
  onClosed: () => void
}

/** An Image's recorded pixel size, when the server knows it (#28). */
function dimensionsOf(image: Attachment): { width: number; height: number } | null {
  const { width, height } = image as Attachment & { width?: number | null; height?: number | null }
  return width && height ? { width, height } : null
}

function ImageStrip({ images, start, onClosed }: ImageStripProps) {
  const box = useRef<HTMLDivElement>(null)

  // Every way of closing goes through history, so the entry is always used up.
  useEffect(() => {
    const onPop = () => onClosed()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') history.back()
    }
    addEventListener('popstate', onPop)
    addEventListener('keydown', onKey)
    // Lock the Note behind the strip.
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      removeEventListener('popstate', onPop)
      removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClosed])
  const [current, setCurrent] = useState(start)
  // Images without recorded dimensions hold a placeholder height until they load.
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(new Set())
  const markLoaded = (id: number) => setLoaded((was) => (was.has(id) ? was : new Set(was).add(id)))
  // Until the person scrolls, the strip holds the tapped Image in place.
  const anchored = useRef(true)

  // Scroll to the tapped Image at once, rather than when every Image has
  // loaded (lazy ones may never load). Images above it that size themselves
  // later would push it down, so it's put back each time the strip's content
  // resizes, until the person scrolls the strip themselves.
  useLayoutEffect(() => {
    const strip = box.current
    const target = strip?.querySelector<HTMLElement>(`[data-index="${start}"]`)
    if (!strip || !target) return
    const hold = () => {
      if (anchored.current) target.scrollIntoView({ block: 'start' })
    }
    hold()
    const observer = new ResizeObserver(hold)
    for (const child of strip.children) observer.observe(child)
    const release = () => {
      anchored.current = false
    }
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    for (const e of events) strip.addEventListener(e, release, { passive: true })
    return () => {
      observer.disconnect()
      for (const e of events) strip.removeEventListener(e, release)
    }
  }, [start])

  // "n of N": the last Image whose top is above 40% of the screen.
  const onScroll = () => {
    if (anchored.current || !box.current) return
    let k = 0
    box.current.querySelectorAll<HTMLElement>('[data-index]').forEach((el, n) => {
      if (el.getBoundingClientRect().top < innerHeight * 0.4) k = n
    })
    setCurrent(k)
  }

  const shown = images[current]
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="Images"
      onScroll={onScroll}
      className="fixed inset-0 z-[90] overflow-y-auto overflow-x-hidden overscroll-contain bg-black"
    >
      <div className="sticky top-0 z-10 flex items-center gap-3 bg-black/80 px-4 py-3 text-sm text-white backdrop-blur">
        <span data-testid="strip-position" className="font-semibold tabular-nums">
          {current + 1} of {images.length}
        </span>
        <span data-testid="strip-filename" className="min-w-0 flex-1 truncate opacity-80">
          {shown?.filename}
        </span>
        {shown && (
          <a
            href={attachmentUrl(shown.id)}
            target="_blank"
            rel="noopener"
            className="rounded-full bg-white/20 px-3 py-1"
          >
            Original
          </a>
        )}
        <button type="button" className="rounded-full bg-white/20 px-3 py-1" onClick={() => history.back()}>
          Done
        </button>
      </div>
      {images.map((image, k) => {
        const size = dimensionsOf(image)
        return (
          <img
            key={image.id}
            data-index={k}
            src={imageUrl(image.id)}
            alt={image.filename}
            width={size?.width}
            height={size?.height}
            loading={k === start ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={() => markLoaded(image.id)}
            onError={() => markLoaded(image.id)}
            className={`mb-3 block h-auto w-full scroll-mt-12 ${size || loaded.has(image.id) ? '' : 'min-h-24 bg-stone-900'}`}
          />
        )
      })}
      <p className="px-6 pb-16 pt-4 text-center text-xs text-white/50">Pinch to zoom. Done or Back to close.</p>
    </div>,
    document.body,
  )
}
