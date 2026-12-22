// PROTOTYPE (wayfinder ticket "Prototype Image presentation on mobile: tall images and full-screen View").
// Hosted in the winning editor (variant A, "One document") so the Images sit in a real Note.
//   ?variant=A|B|C|D  how Images sit inline in the Note (the pink bar's arrows)
//   ?viewer=1|2|3     the full-screen View (the "Viewer" button in the pink bar)
// Tap an Image to select it, then tap View. The seed Images are SVGs at real phone-photo sizes,
// plus a long receipt and a long screenshot, the shapes that make a height cap matter.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, useEditor, type NodeViewProps } from '@tiptap/react'
import { PrototypeSwitcher, useVariantParam } from '../PrototypeSwitcher'
import {
  addAttachment, baseExtensions, file, getAttachment, img, insertFiles, link, makeFileNode, makeImageNode, p, t, usePicker,
  type Attachment,
} from '../note-editor/shared'
import { FileView, Title } from '../note-editor/VariantA'
import { GestureViewer, StripViewer } from './viewers'

const INLINE: Record<string, string> = {
  A: 'Uncapped, full height',
  B: 'Capped at 60%, cropped',
  C: 'Capped at 60%, whole image',
  D: 'Capped, Show all expands',
}
const VIEWERS: Record<string, string> = { '1': 'One Image, tap to close', '2': 'Swipe between Images', '3': 'Scrolling strip' }
const CAP = 0.6

// ---------- seed Images ----------

const svgAttachment = (w: number, h: number, body: string, name: string) =>
  addAttachment(
    new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`], { type: 'image/svg+xml' }),
    name,
  )

function photo(w: number, h: number, label: string, hue: number, fine: string, name: string) {
  const step = Math.round(Math.min(w, h) / 8)
  return svgAttachment(
    w,
    h,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,70%)"/><stop offset="1" stop-color="hsl(${hue + 50},50%,35%)"/></linearGradient>
<pattern id="p" width="${step}" height="${step}" patternUnits="userSpaceOnUse"><path d="M ${step} 0 L 0 0 0 ${step}" fill="none" stroke="white" stroke-opacity=".35" stroke-width="${step / 40}"/></pattern></defs>
<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#p)"/>
<g font-family="sans-serif" fill="white" text-anchor="middle">
<text x="50%" y="46%" font-size="${Math.min(w, h * 2) / 14}">${label}</text>
<text x="50%" y="56%" font-size="${Math.min(w, h * 2) / 30}" opacity=".8">${w} × ${h}</text></g>
<text x="${w - step / 3}" y="${h - step / 3}" font-family="sans-serif" font-size="${Math.min(w, h) / 90}" fill="white" text-anchor="end">${fine}</text>`,
    name,
  )
}

function receipt() {
  const names = ['Fridge RF-5000', 'Delivery', 'Install kit', 'Water line 3 m', 'Old unit removal', 'Filter 2-pack', 'Door alarm module', 'Levelling feet']
  const rows = Array.from({ length: 28 }, (_, n) => {
    const y = 300 + n * 80
    return `<text x="60" y="${y}">${names[n % names.length]}</text><text x="740" y="${y}" text-anchor="end">$${(19 + ((n * 37) % 90)).toFixed(2)}</text>`
  }).join('')
  return svgAttachment(
    800,
    3200,
    `<rect width="100%" height="100%" fill="#fffdf7"/><g font-family="monospace" font-size="34" fill="#222">
<text x="400" y="120" text-anchor="middle" font-size="56" font-weight="bold">APPLIANCE WORLD</text>
<text x="400" y="190" text-anchor="middle">Tax invoice · 14/03/2026</text>${rows}
<line x1="60" x2="740" y1="2620" y2="2620" stroke="#222" stroke-width="3" stroke-dasharray="12 8"/>
<text x="60" y="2730" font-size="56" font-weight="bold">TOTAL</text><text x="740" y="2730" text-anchor="end" font-size="56" font-weight="bold">$1,284.00</text>
<text x="400" y="2950" text-anchor="middle">Warranty: 2 years from purchase.</text>
<text x="400" y="3010" text-anchor="middle">Keep this receipt.</text></g>`,
    'receipt.svg',
  )
}

function errorCodes() {
  const what = ['Door open too long', 'Freezer sensor fault', 'Fan motor stalled', 'Defrost heater open', 'Ice maker jam', 'Water valve fault', 'Comms error, reset power', 'Temperature high']
  const rows = Array.from({ length: 60 }, (_, n) => {
    const y = 260 + n * 92
    return `<rect x="0" y="${y - 62}" width="1170" height="92" fill="${n % 2 ? '#f4f4f5' : '#fff'}"/>
<text x="60" y="${y}" font-weight="bold" fill="#b91c1c">E${String(n + 1).padStart(2, '0')}</text><text x="220" y="${y}">${what[n % what.length]}</text>`
  }).join('')
  return svgAttachment(
    1170,
    5900,
    `<rect width="100%" height="100%" fill="#fff"/><rect width="1170" height="150" fill="#1d4ed8"/>
<g font-family="sans-serif" font-size="42" fill="#111"><text x="60" y="95" fill="white" font-size="52" font-weight="bold">Error codes</text>${rows}
<text x="585" y="5800" text-anchor="middle" fill="#666">End of list. Anything else: call service.</text></g>`,
    'error-codes-screenshot.svg',
  )
}

const seedImages = {
  landscape: photo(4032, 3024, 'Door seal, 4:3 photo', 190, 'fine print to zoom into', 'door-seal.svg'),
  portrait: photo(3024, 4032, 'Filter label, 3:4 photo', 20, 'Part no. DA29-00020B (zoom in)', 'filter-label.svg'),
  receipt: receipt(),
  errors: errorCodes(),
  pano: photo(4000, 900, 'Kitchen panorama', 120, 'far right corner', 'kitchen-pano.svg'),
}
const warranty = addAttachment(new Blob(['Warranty: 2 years parts and labour.\n'], { type: 'text/plain' }), 'warranty-terms.txt')

const content = {
  type: 'doc',
  content: [
    { type: 'title', content: [t('Fridge')] },
    p(t('Model RF-5000, bought March 2026. Terms are in '), file(warranty), t('.')),
    img(seedImages.landscape),
    p(t('The door seal on the left is coming away at the corner.')),
    img(seedImages.portrait),
    p(t('Water filter part number is on the label. Reorder from '), link('https://example.com/parts/da29-00020b')),
    img(seedImages.receipt),
    p(t('The receipt, for the warranty. The total is at the very bottom.')),
    img(seedImages.errors),
    p(t('Error codes, a long screenshot from the manual app.')),
    img(seedImages.pano),
    p(t('Kitchen, for scale.')),
  ],
}

// ---------- inline Image variants ----------

const Ctx = createContext<{ inline: string; open: (id: string) => void }>({ inline: 'A', open: () => {} })

function ImageView({ node, selected, deleteNode }: NodeViewProps) {
  const a = getAttachment(node.attrs.attachmentId)
  const { inline, open } = useContext(Ctx)
  const [expanded, setExpanded] = useState(false)
  const [tall, setTall] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const el = imgRef.current
    if (!el) return
    const check = () => setTall(el.offsetHeight > innerHeight * CAP + 1)
    const ro = new ResizeObserver(check)
    ro.observe(el)
    addEventListener('resize', check)
    return () => (ro.disconnect(), removeEventListener('resize', check))
  }, [inline])
  if (!a) return <NodeViewWrapper>missing image</NodeViewWrapper>

  const ring = selected ? 'ring-4 ring-sky-500' : ''
  const capped = inline === 'B' || (inline === 'D' && !expanded)
  const chips = selected && (
    <div className="absolute right-2 top-2 z-10 flex gap-2">
      <button className="rounded-full bg-white/90 px-3 py-1 text-sm shadow" onClick={() => open(a.id)}>
        View
      </button>
      <button className="rounded-full bg-red-600 px-3 py-1 text-sm text-white shadow" onClick={deleteNode}>
        Delete
      </button>
    </div>
  )

  if (inline === 'C')
    return (
      <NodeViewWrapper className="relative my-3">
        <div className={`flex justify-center overflow-hidden rounded-lg bg-stone-200 ${ring}`}>
          <img ref={imgRef} src={a.url} alt={a.name} className="block h-auto max-h-[60svh] w-auto max-w-full" />
        </div>
        {chips}
      </NodeViewWrapper>
    )

  return (
    <NodeViewWrapper className="relative my-3">
      <div className={`relative overflow-hidden rounded-lg ${capped ? 'max-h-[60svh]' : ''} ${ring}`}>
        <img ref={imgRef} src={a.url} alt={a.name} className="block h-auto w-full" />
        {capped && tall && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-20 items-end justify-center bg-gradient-to-t from-black/60 to-transparent pb-2">
            {inline === 'B' && <span className="rounded-full bg-black/50 px-3 py-1 text-xs text-white">↕ Tall image · View to see all of it</span>}
          </div>
        )}
      </div>
      {inline === 'D' && tall && (
        <button
          className={`${expanded ? 'mt-1' : 'absolute bottom-2 left-1/2 -translate-x-1/2'} mx-auto block rounded-full bg-white/90 px-4 py-1 text-sm shadow ring-1 ring-stone-300`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setExpanded((x) => !x)}
        >
          {expanded ? 'Show less ↑' : 'Show all ↓'}
        </button>
      )}
      {chips}
    </NodeViewWrapper>
  )
}

// ---------- the page ----------

function useParam(name: string, keys: string[]): [string, (k: string) => void] {
  const read = () => {
    const v = new URLSearchParams(location.search).get(name)
    return v && keys.includes(v) ? v : keys[0]
  }
  const [v, setV] = useState(read)
  const set = (k: string) => {
    const url = new URL(location.href)
    url.searchParams.set(name, k)
    history.replaceState(history.state, '', url)
    setV(k)
  }
  return [v, set]
}

export function ImagePresentationPrototype() {
  const inlineKeys = Object.keys(INLINE)
  const viewerKeys = Object.keys(VIEWERS)
  const [inline, setInline] = useVariantParam(inlineKeys)
  const [viewer, setViewer] = useParam('viewer', viewerKeys)
  const [open, setOpen] = useState<{ images: Attachment[]; start: number } | null>(null)
  const [menu, setMenu] = useState(false)
  const [vp, setVp] = useState({ w: innerWidth, h: innerHeight })
  useEffect(() => {
    const on = () => setVp({ w: innerWidth, h: innerHeight })
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])

  const editor = useEditor({
    extensions: [
      ...baseExtensions({ documentContent: 'title block+', placeholder: ({ node }) => (node.type.name === 'title' ? 'Title' : '') }),
      Title,
      makeImageNode(ImageView),
      makeFileNode(FileView, true),
    ],
    content,
    immediatelyRender: true,
  })
  const picker = usePicker((files, force) => editor && insertFiles(editor, files, force))

  const openViewer = (id: string) => {
    if (!editor) return
    const images: Attachment[] = []
    editor.state.doc.descendants((n) => {
      const a = n.type.name === 'image' ? getAttachment(n.attrs.attachmentId) : undefined
      if (a) images.push(a)
    })
    setOpen({ images, start: Math.max(0, images.findIndex((a) => a.id === id)) })
  }
  const close = () => setOpen(null)
  const nextViewer = () => setViewer(viewerKeys[(viewerKeys.indexOf(viewer) + 1) % viewerKeys.length])

  return (
    <Ctx.Provider value={{ inline, open: openViewer }}>
      <div className="mx-auto max-w-prose px-4 pb-40 pt-6">
        <div className="mb-2 text-xs text-stone-400">
          Inline {inline} ({INLINE[inline]}) · Viewer {viewer} ({VIEWERS[viewer]}) · screen {vp.w}×{vp.h} · cap {Math.round(vp.h * CAP)}px
        </div>
        <EditorContent editor={editor} />
      </div>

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
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setMenu((m) => !m)}
        >
          {menu ? '×' : '+'}
        </button>
      </div>

      {open &&
        (viewer === '3' ? (
          <StripViewer {...open} onClose={close} />
        ) : (
          <GestureViewer {...open} carousel={viewer === '2'} onClose={close} />
        ))}

      {!open && (
        <PrototypeSwitcher
          variants={inlineKeys}
          current={inline}
          labels={INLINE}
          onChange={setInline}
          extra={
            <button className="rounded-full bg-white/20 px-3 py-1.5 font-semibold" onClick={nextViewer}>
              Viewer {viewer} ↻
            </button>
          }
        />
      )}
    </Ctx.Provider>
  )
}
