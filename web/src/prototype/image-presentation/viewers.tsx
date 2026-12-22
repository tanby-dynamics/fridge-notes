// PROTOTYPE (wayfinder ticket "Prototype Image presentation on mobile"): the full-screen View, three ways.
//   GestureViewer carousel=false  → viewer 1, "One Image, tap to close"
//   GestureViewer carousel=true   → viewer 2, "Swipe between Images"
//   StripViewer                   → viewer 3, "Scrolling strip"
// Every viewer pushes a history entry, so the phone's Back button or gesture closes it. Escape closes on desktop.
import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import type { Attachment } from '../note-editor/shared'

export type ViewerProps = { images: Attachment[]; start: number; onClose: () => void }

function useViewport() {
  const [s, set] = useState({ w: innerWidth, h: innerHeight })
  useEffect(() => {
    const on = () => set({ w: innerWidth, h: innerHeight })
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])
  return s
}

function useModal(onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    history.pushState({ prototypeViewer: true }, '')
    let popped = false
    const onPop = () => {
      popped = true
      close.current()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    addEventListener('popstate', onPop)
    addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      removeEventListener('popstate', onPop)
      removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      if (!popped) history.back()
    }
  }, [])
}

type Z = { s: number; x: number; y: number } // translate(x, y) scale(s), relative to the screen centre
const Z0: Z = { s: 1, x: 0, y: 0 }
const MAX_ZOOM = 6
type Mode = 'idle' | 'pending' | 'pan' | 'swipe' | 'dismiss' | 'none' | 'pinch'

/**
 * Pinch-zoom, pan, double-tap zoom (a tall Image zooms to fit the width) and, for the carousel,
 * a horizontal swipe between Images and a swipe down to close. Wheel zooms on desktop.
 */
export function GestureViewer({ images, start, onClose, carousel }: ViewerProps & { carousel: boolean }) {
  useModal(onClose)
  const vp = useViewport()
  const list = carousel ? images : [images[start]]
  const [i, setI] = useState(carousel ? start : 0)
  const [z, setZ] = useState<Z>(Z0)
  const zr = useRef(Z0)
  const setZoom = (n: Z) => {
    zr.current = n
    setZ(n)
  }
  const [drag, setDrag] = useState({ dx: 0, dy: 0 })
  const [anim, setAnim] = useState(false)
  const [chrome, setChrome] = useState(true)
  const [, bump] = useState(0)
  const dims = useRef(new Map<string, { w: number; h: number }>())
  const g = useRef({
    pts: new Map<number, { x: number; y: number }>(),
    mode: 'idle' as Mode,
    sx: 0,
    sy: 0,
    t0: 0,
    z0: Z0,
    d0: 1,
    q0: { x: 0, y: 0 },
    moved: 0,
    pinched: false,
    lastTap: { t: 0, x: 0, y: 0 },
    tapTimer: 0,
  })
  useEffect(() => () => clearTimeout(g.current.tapTimer), [])

  const cur = list[i]
  const fit = (a: Attachment) => {
    const d = dims.current.get(a.id)
    if (!d) return null
    const k = Math.min(vp.w / d.w, vp.h / d.h)
    return { w: d.w * k, h: d.h * k }
  }
  const clamp = (n: Z): Z => {
    const f = fit(cur)
    if (!f || n.s <= 1) return Z0
    const mx = Math.max(0, (f.w * n.s - vp.w) / 2)
    const my = Math.max(0, (f.h * n.s - vp.h) / 2)
    return { s: Math.min(MAX_ZOOM, n.s), x: Math.min(mx, Math.max(-mx, n.x)), y: Math.min(my, Math.max(-my, n.y)) }
  }
  const rel = (x: number, y: number) => ({ x: x - vp.w / 2, y: y - vp.h / 2 })
  const go = (d: number) => {
    const n = Math.min(list.length - 1, Math.max(0, i + d))
    setAnim(true)
    setI(n)
    setZoom(Z0)
  }

  useEffect(() => {
    if (!carousel) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const startPinch = () => {
    const G = g.current
    const [a, b] = [...G.pts.values()]
    G.mode = 'pinch'
    G.pinched = true
    G.d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1
    const m = rel((a.x + b.x) / 2, (a.y + b.y) / 2)
    G.z0 = zr.current
    G.q0 = { x: (m.x - G.z0.x) / G.z0.s, y: (m.y - G.z0.y) / G.z0.s }
    setDrag({ dx: 0, dy: 0 })
  }

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const G = g.current
    G.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    setAnim(false)
    if (G.pts.size === 2) startPinch()
    else if (G.pts.size === 1) {
      Object.assign(G, { mode: 'pending', sx: e.clientX, sy: e.clientY, t0: performance.now(), z0: zr.current, moved: 0, pinched: false })
    }
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const G = g.current
    if (!G.pts.has(e.pointerId)) return
    G.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (G.mode === 'pinch') {
      if (G.pts.size < 2) return
      const [a, b] = [...G.pts.values()]
      const s = Math.min(MAX_ZOOM, Math.max(0.7, (G.z0.s * Math.hypot(a.x - b.x, a.y - b.y)) / G.d0))
      const m = rel((a.x + b.x) / 2, (a.y + b.y) / 2)
      setZoom({ s, x: m.x - s * G.q0.x, y: m.y - s * G.q0.y })
      return
    }
    const dx = e.clientX - G.sx
    const dy = e.clientY - G.sy
    G.moved = Math.max(G.moved, Math.hypot(dx, dy))
    if (G.mode === 'pending' && G.moved > 8) {
      if (G.z0.s > 1.01) G.mode = 'pan'
      else if (carousel && Math.abs(dx) > Math.abs(dy)) G.mode = list.length > 1 ? 'swipe' : 'none'
      else if (carousel && dy > 0) G.mode = 'dismiss'
      else G.mode = 'none'
    }
    if (G.mode === 'pan') setZoom(clamp({ s: G.z0.s, x: G.z0.x + dx, y: G.z0.y + dy }))
    if (G.mode === 'swipe') {
      const edge = (i === 0 && dx > 0) || (i === list.length - 1 && dx < 0)
      setDrag({ dx: edge ? dx / 3 : dx, dy: 0 })
    }
    if (G.mode === 'dismiss') setDrag({ dx: 0, dy: Math.max(0, dy) })
  }

  const tap = (x: number, y: number) => {
    const G = g.current
    const now = performance.now()
    if (now - G.lastTap.t < 300 && Math.hypot(x - G.lastTap.x, y - G.lastTap.y) < 40) {
      clearTimeout(G.tapTimer)
      G.lastTap.t = 0
      setAnim(true)
      if (zr.current.s > 1.01) return setZoom(Z0)
      const f = fit(cur)
      const S = f && f.w < vp.w * 0.8 ? vp.w / f.w : 2.5 // a tall Image zooms to fill the width
      const p = rel(x, y)
      return setZoom(clamp({ s: S, x: p.x * (1 - S), y: p.y * (1 - S) }))
    }
    G.lastTap = { t: now, x, y }
    G.tapTimer = window.setTimeout(() => (carousel ? setChrome((c) => !c) : onClose()), 300)
  }

  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const G = g.current
    if (!G.pts.delete(e.pointerId)) return
    if (G.mode === 'pinch') {
      const settled = clamp(zr.current)
      setAnim(true)
      setZoom(settled)
      if (G.pts.size === 1) {
        const [p] = [...G.pts.values()]
        Object.assign(G, { mode: 'pan', sx: p.x, sy: p.y, z0: settled })
      } else G.mode = 'idle'
      return
    }
    if (G.pts.size > 0) return
    const dx = e.clientX - G.sx
    const dy = e.clientY - G.sy
    const dt = performance.now() - G.t0
    if (G.mode === 'swipe') {
      const flick = dt < 250 && Math.abs(dx) > 40
      let n = i
      if ((dx < -vp.w * 0.25 || (flick && dx < 0)) && i < list.length - 1) n = i + 1
      if ((dx > vp.w * 0.25 || (flick && dx > 0)) && i > 0) n = i - 1
      setAnim(true)
      setDrag({ dx: 0, dy: 0 })
      if (n !== i) go(n - i)
    } else if (G.mode === 'dismiss') {
      if (dy > 120 || (dt < 250 && dy > 50)) onClose()
      else {
        setAnim(true)
        setDrag({ dx: 0, dy: 0 })
      }
    } else if (G.mode === 'pending' && dt < 300 && !G.pinched) tap(e.clientX, e.clientY)
    G.mode = 'idle'
  }

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const zc = zr.current
    const s = Math.min(MAX_ZOOM, Math.max(1, zc.s * Math.exp(-e.deltaY * 0.002)))
    const p = rel(e.clientX, e.clientY)
    const q = { x: (p.x - zc.x) / zc.s, y: (p.y - zc.y) / zc.s }
    setAnim(false)
    setZoom(clamp({ s, x: p.x - s * q.x, y: p.y - s * q.y }))
  }

  const transition = anim ? 'transform 220ms ease-out' : 'none'
  const fade = 1 - Math.min(drag.dy / 300, 0.8)

  return (
    <div
      className="fixed inset-0 z-[90] touch-none select-none overflow-hidden"
      style={{ background: `rgba(0,0,0,${fade})` }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
      onTransitionEnd={() => setAnim(false)}
    >
      <div className="flex h-full" style={{ width: vp.w * list.length, transform: `translateX(${-i * vp.w + drag.dx}px)`, transition }}>
        {list.map((a, k) => {
          const f = fit(a)
          const on = k === i
          return (
            <div key={a.id} className="flex h-full shrink-0 items-center justify-center overflow-hidden" style={{ width: vp.w }}>
              <img
                src={a.url}
                alt={a.name}
                draggable={false}
                onLoad={(e) => {
                  dims.current.set(a.id, { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                  bump((n) => n + 1)
                }}
                className={f ? 'max-w-none' : 'max-h-full max-w-full'}
                style={{
                  ...(f && { width: f.w, height: f.h }),
                  transform: on ? `translate(${z.x}px, ${z.y + drag.dy}px) scale(${z.s * (1 - drag.dy / 1500)})` : undefined,
                  transition,
                }}
              />
            </div>
          )
        })}
      </div>

      {chrome && (
        <>
          <div
            className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/70 to-transparent px-4 pb-8 pt-3 text-sm text-white"
            style={{ opacity: fade }}
          >
            {carousel && (
              <span className="font-semibold tabular-nums">
                {i + 1} / {list.length}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate opacity-80">{cur.name}</span>
            {z.s > 1.01 && <span className="tabular-nums opacity-80">{z.s.toFixed(1)}×</span>}
            <button className="pointer-events-auto rounded-full bg-white/20 px-3 py-1" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
              ✕
            </button>
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-16 text-center text-xs text-white/60" style={{ opacity: fade }}>
            {carousel
              ? 'Swipe for the next Image · pinch or double-tap to zoom · swipe down, ✕ or Back to close · tap to hide this'
              : 'Pinch or double-tap to zoom · tap, ✕ or Back to close'}
          </div>
        </>
      )}
    </div>
  )
}

/** Every Image in the Note at full width, one under another, opened at the tapped one. Zoom is the browser's own pinch. */
export function StripViewer({ images, start, onClose }: ViewerProps) {
  useModal(onClose)
  const box = useRef<HTMLDivElement>(null)
  const [cur, setCur] = useState(start)
  const loaded = useRef(0)
  const onLoad = () => {
    if (++loaded.current !== images.length) return
    box.current?.querySelector<HTMLElement>(`[data-k="${start}"]`)?.scrollIntoView()
  }
  const onScroll = () => {
    let k = 0
    box.current!.querySelectorAll<HTMLElement>('[data-k]').forEach((el, n) => {
      if (el.getBoundingClientRect().top < innerHeight * 0.4) k = n
    })
    setCur(k)
  }
  return (
    <div ref={box} onScroll={onScroll} className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-black">
      <div className="sticky top-0 z-10 flex items-center gap-3 bg-black/80 px-4 py-3 text-sm text-white backdrop-blur">
        <span className="font-semibold tabular-nums">
          {cur + 1} of {images.length}
        </span>
        <span className="min-w-0 flex-1 truncate opacity-80">{images[cur].name}</span>
        <button className="rounded-full bg-white/20 px-3 py-1" onClick={onClose}>
          Done
        </button>
      </div>
      {images.map((a, k) => (
        <img key={a.id} data-k={k} src={a.url} alt={a.name} onLoad={onLoad} className="mb-3 block h-auto w-full scroll-mt-12" />
      ))}
      <p className="px-6 pb-16 pt-4 text-center text-xs text-white/50">
        Every Image in this Note, full width. Pinch uses the browser's own zoom. Done or Back to close.
      </p>
    </div>
  )
}
