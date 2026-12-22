// PROTOTYPE (wayfinder: "Prototype the app shell"): in-memory notes and the pieces every shell variant shares.
// Nothing is persisted. The note body is a static look-alike of the chosen editor (variant A, "One document"):
// shell placement is the question here, not editing.
import { useRef, useState, type ReactNode } from 'react'

// ---------- attachments ----------

export type Attachment = { id: string; kind: 'image' | 'file'; name: string; size: number; url: string }
let attCounter = 0
function svgUrl(w: number, h: number, label: string, hue: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,75%)"/><stop offset="1" stop-color="hsl(${hue + 60},60%,45%)"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<text x="50%" y="50%" font-family="sans-serif" font-size="${Math.round(w / 14)}" fill="white" text-anchor="middle">${label}</text></svg>`
  return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
}
const image = (name: string, w: number, h: number, hue: number): Attachment => ({
  id: `att-${++attCounter}`, kind: 'image', name, size: Math.round(w * h * 0.4), url: svgUrl(w, h, name, hue),
})
const fileAtt = (name: string, size: number): Attachment => ({ id: `att-${++attCounter}`, kind: 'file', name, size, url: '#' })

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}
export const extLabel = (name: string) => (name.includes('.') ? name.split('.').pop()!.slice(0, 4).toUpperCase() : 'FILE')

// ---------- notes ----------

export type Inline = string | { link: string } | { file: Attachment }
export type Block = { p: Inline[] } | { img: Attachment }
export type Note = { id: string; title: string; createdAt: number; editedAt: number; blocks: Block[] }

const NOW = new Date('2026-12-22T10:30:00').getTime()
const H = 3600_000
const D = 24 * H
let noteCounter = 0
const mk = (title: string, created: number, edited: number, blocks: Block[]): Note => ({
  id: `n${++noteCounter}`, title, createdAt: NOW - created, editedAt: NOW - edited, blocks,
})

function seedNotes(): Note[] {
  return [
    mk('House stuff', 40 * D, 0.2 * H, [
      { p: ['Guest Wi-Fi details are in ', { file: fileAtt('wifi-details.txt', 64) }, ' and the router admin page is ', { link: 'http://192.168.1.1' }, '.'] },
      { img: image('panorama.svg', 1600, 500, 190) },
      { p: ['Bin night is Tuesday. Council calendar: ', { link: 'https://example.com/waste/collection-calendar-2027-residential-zone-4' }] },
      { img: image('receipt.svg', 600, 1500, 20) },
      { p: ['Firmware backup, just in case: ', { file: fileAtt('router-firmware-backup.bin', 2_400_000) }] },
    ]),
    mk('Shopping', 2 * D, 3 * H, [{ p: ['eggs, milk, sourdough, coffee beans, dishwasher tablets, the good olive oil'] }]),
    mk('', 1 * D, 1 * D, [{ p: ['Plumber said he can come Thursday after 2. Number is on the fridge magnet. Ask about the hot water tank pressure valve.'] }]),
    mk('Christmas lunch', 12 * D, 1.5 * D, [
      { p: ['Ham glaze recipe: ', { link: 'https://example.org/recipes/maple-mustard-ham-glaze' }] },
      { p: ['Who brings what: Nan (pavlova), Sam (salads), us (ham, drinks).'] },
      { img: image('table-plan.svg', 1200, 900, 300) },
    ]),
    mk('Kids school term dates 2027 and the uniform shop opening hours', 20 * D, 4 * D, [
      { p: ['Term 1 starts 28 Jan. Uniform shop open Wed 8–9:30am. Full calendar in ', { file: fileAtt('term-dates-2027.pdf', 412_000) }] },
    ]),
    mk('', 6 * D, 6 * D, [{ img: image('whiteboard-photo.svg', 1200, 1600, 140) }, { p: ['Photo of the whiteboard before we wiped it.'] }]),
    mk('Car', 90 * D, 9 * D, [
      { p: ['Rego due March. Service at 120,000 km. Manual: ', { file: fileAtt('owners-manual.pdf', 38_500_000) }] },
      { p: ['Tyre place: ', { link: 'https://example.com/tyres' }] },
    ]),
    mk('Router config', 200 * D, 30 * D, [{ p: ['Backup of the config before the firmware update: ', { file: fileAtt('config-2026-11.tar.gz', 880_000_000) }] }]),
    mk('Books to read', 300 * D, 45 * D, [{ p: ['The Overstory, Piranesi, A Psalm for the Wild-Built, Tomorrow and Tomorrow and Tomorrow'] }]),
    mk('', 400 * D, 120 * D, [{ p: ['pin for the side gate is the year we moved in backwards'] }]),
  ]
}

// ---------- labels, previews, collections ----------

export const isUntitled = (n: Note) => n.title.trim() === ''
const dateFmt = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('en-AU', { hour: 'numeric', minute: '2-digit' })
/** Untitled notes are labelled by their creation date (GLOSSARY: Title). */
export const labelOf = (n: Note) => (isUntitled(n) ? `${dateFmt.format(n.createdAt)}, ${timeFmt.format(n.createdAt)}` : n.title)

const inlineText = (i: Inline) => (typeof i === 'string' ? i : 'link' in i ? i.link : i.file.name)
export const bodyText = (n: Note) =>
  n.blocks.map((b) => ('p' in b ? b.p.map(inlineText).join('') : `[${b.img.name}]`)).join(' ')
export const previewOf = (n: Note) =>
  n.blocks.flatMap((b) => ('p' in b ? [b.p.map(inlineText).join('')] : [])).join(' ').trim() || 'No text'
export const firstImage = (n: Note) => n.blocks.find((b): b is { img: Attachment } => 'img' in b)?.img

export function collect(n: Note) {
  const images: Attachment[] = [], files: Attachment[] = [], links: string[] = []
  for (const b of n.blocks) {
    if ('img' in b) images.push(b.img)
    else for (const i of b.p) if (typeof i !== 'string') ('link' in i ? links.push(i.link) : files.push(i.file))
  }
  return { images, files, links }
}

export function relTime(ms: number) {
  const d = NOW - ms
  if (d < 60_000) return 'just now'
  if (d < H) return `${Math.round(d / 60_000)} min ago`
  if (d < D) return `${Math.round(d / H)} h ago`
  if (d < 7 * D) return `${Math.round(d / D)} d ago`
  return dateFmt.format(ms)
}

// ---------- store ----------

export type SortKey = 'edited' | 'created'
export type DeleteOutcome = { deleted: Note; current: Note; replacedEmpty: boolean }

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>(seedNotes)
  const [currentId, setCurrentId] = useState(notes[0].id)
  const [sort, setSort] = useState<SortKey>('edited')
  const clock = useRef(NOW)
  const tick = () => (clock.current += 1000)

  const sorted = [...notes].sort((a, b) => (sort === 'edited' ? b.editedAt - a.editedAt : b.createdAt - a.createdAt))
  const current = notes.find((n) => n.id === currentId) ?? sorted[0]

  return {
    notes: sorted,
    current,
    sort,
    setSort,
    open: (id: string) => setCurrentId(id),
    create() {
      const t = tick()
      const n: Note = { id: `n${++noteCounter}`, title: '', createdAt: t, editedAt: t, blocks: [] }
      setNotes((ns) => [n, ...ns])
      setCurrentId(n.id)
      return n
    },
    setTitle(id: string, title: string) {
      const t = tick()
      setNotes((ns) => ns.map((n) => (n.id === id ? { ...n, title, editedAt: t } : n)))
    },
    setText(id: string, text: string) {
      const t = tick()
      setNotes((ns) => ns.map((n) => (n.id === id ? { ...n, blocks: [{ p: [text] }], editedAt: t } : n)))
    },
    /** Deleting the Current note falls back to the newest remaining one; deleting the last note leaves a fresh empty one. */
    remove(id: string): DeleteOutcome {
      const deleted = notes.find((n) => n.id === id)!
      const rest = sorted.filter((n) => n.id !== id)
      let next: Note
      let replacedEmpty = false
      if (rest.length === 0) {
        const t = tick()
        next = { id: `n${++noteCounter}`, title: '', createdAt: t, editedAt: t, blocks: [] }
        replacedEmpty = true
        setNotes([next])
      } else {
        next = id === currentId ? rest[0] /* top of the list, in the chosen sort */ : current
        setNotes((ns) => ns.filter((n) => n.id !== id))
      }
      setCurrentId(next.id)
      return { deleted, current: next, replacedEmpty }
    },
  }
}
export type NotesStore = ReturnType<typeof useNotes>

// ---------- search ----------

export type Hit = { note: Note; titleHit: boolean; snippet: ReactNode | null }

export function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'))
  return <>{parts.map((s, i) => (s.toLowerCase() === q.toLowerCase() ? <mark key={i} className="rounded bg-amber-200 px-0.5">{s}</mark> : s))}</>
}

export function search(notes: Note[], q: string): Hit[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  return notes.flatMap((note) => {
    const titleHit = labelOf(note).toLowerCase().includes(needle)
    const body = bodyText(note)
    const at = body.toLowerCase().indexOf(needle)
    if (!titleHit && at < 0) return []
    const snippet =
      at < 0 ? null : (
        <>
          {at > 30 ? '…' : ''}
          <Highlight text={body.slice(Math.max(0, at - 30), at + needle.length + 60)} q={q.trim()} />…
        </>
      )
    return [{ note, titleHit, snippet }]
  })
}

// ---------- the note itself (look-alike of editor variant A) ----------

function FilePill({ a }: { a: Attachment }) {
  return (
    <span className="mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 align-baseline text-sm">
      <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white">{extLabel(a.name)}</span>
      <span className="truncate">{a.name}</span>
      <span className="whitespace-nowrap text-stone-500">{formatSize(a.size)}</span>
    </span>
  )
}

export function NoteBody({ note, store, showFab = true, header }: { note: Note; store: NotesStore; showFab?: boolean; header?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-prose px-4 pb-40 pt-4 [overflow-wrap:anywhere]">
      {header ?? <div className="mb-2 text-xs text-stone-400">edited {relTime(note.editedAt)}</div>}
      <input
        className="note-title w-full bg-transparent outline-none placeholder:text-stone-300"
        placeholder={isUntitled(note) ? labelOf(note) : 'Title'}
        value={note.title}
        onChange={(e) => store.setTitle(note.id, e.target.value)}
      />
      {note.blocks.length === 0 ? (
        <textarea
          autoFocus
          className="min-h-[40vh] w-full resize-none bg-transparent leading-relaxed outline-none placeholder:text-stone-300"
          placeholder="Start typing…"
          onChange={(e) => store.setText(note.id, e.target.value)}
        />
      ) : (
        note.blocks.map((b, i) =>
          'img' in b ? (
            <img key={i} src={b.img.url} alt={b.img.name} className="my-3 block h-auto w-full rounded-lg" />
          ) : (
            <p key={i} className="my-2 leading-relaxed">
              {b.p.map((x, j) =>
                typeof x === 'string' ? x : 'link' in x ? <a key={j} className="text-sky-700 underline">{x.link}</a> : <FilePill key={j} a={x.file} />,
              )}
            </p>
          ),
        )
      )}
      {showFab && (
        <button className="fixed bottom-16 right-4 z-30 h-14 w-14 rounded-full bg-sky-600 text-3xl leading-none text-white shadow-xl" title="Insert Image or File (editor)">
          +
        </button>
      )}
    </div>
  )
}

// ---------- attachments-and-links contents ----------

export function AttachmentsAndLinks({ note, layout }: { note: Note; layout: 'sections' | 'tabs' | 'page' }) {
  const { images, files, links } = collect(note)
  const [tab, setTab] = useState<'images' | 'files' | 'links'>('images')
  const imageGrid = images.length ? (
    <div className="grid grid-cols-3 gap-1.5">
      {images.map((a) => (
        <img key={a.id} src={a.url} alt={a.name} className="aspect-square w-full rounded object-cover" />
      ))}
    </div>
  ) : <Empty>No Images</Empty>
  const fileList = files.length ? (
    <ul className="divide-y">
      {files.map((a) => (
        <li key={a.id} className="flex min-w-0 items-center gap-2 py-2.5">
          <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white">{extLabel(a.name)}</span>
          <span className="min-w-0 flex-1 truncate">{a.name}</span>
          <span className="whitespace-nowrap text-sm text-stone-500">{formatSize(a.size)}</span>
          <button className="rounded-full bg-sky-600 px-3 py-0.5 text-sm text-white">Open</button>
        </li>
      ))}
    </ul>
  ) : <Empty>No Files</Empty>
  const linkList = links.length ? (
    <ul className="divide-y">
      {links.map((l, i) => (
        <li key={i} className="flex min-w-0 items-center gap-2 py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{new URL(l).host}</span>
            <span className="block truncate text-xs text-stone-500">{l}</span>
          </span>
          <button className="rounded-full bg-sky-600 px-3 py-0.5 text-sm text-white">Open</button>
        </li>
      ))}
    </ul>
  ) : <Empty>No Links</Empty>

  if (layout === 'tabs') {
    const counts = { images: images.length, files: files.length, links: links.length }
    return (
      <div>
        <div className="mb-3 flex rounded-lg bg-stone-100 p-1 text-sm">
          {(['images', 'files', 'links'] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-md py-1.5 capitalize ${tab === k ? 'bg-white font-semibold shadow' : 'text-stone-500'}`}>
              {k} {counts[k]}
            </button>
          ))}
        </div>
        {tab === 'images' ? imageGrid : tab === 'files' ? fileList : linkList}
      </div>
    )
  }
  const Section = ({ title, n, children }: { title: string; n: number; children: ReactNode }) => (
    <section className="mb-5">
      <h3 className={`mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500 ${layout === 'page' ? 'text-sm' : ''}`}>
        {title} · {n}
      </h3>
      {children}
    </section>
  )
  return (
    <div>
      <Section title="Images" n={images.length}>{imageGrid}</Section>
      <Section title="Files" n={files.length}>{fileList}</Section>
      <Section title="Links" n={links.length}>{linkList}</Section>
    </div>
  )
}
const Empty = ({ children }: { children: ReactNode }) => <p className="py-2 text-sm text-stone-400">{children}</p>

// ---------- toast ----------

export function useToast(at: 'top' | 'bottom' = 'top') {
  const [msg, setMsg] = useState<ReactNode>(null)
  const timer = useRef<number>(undefined)
  const show = (m: ReactNode) => {
    setMsg(m)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 4000)
  }
  const el = msg && (
    <div className={`fixed inset-x-3 ${at === 'top' ? 'top-3' : 'bottom-24'} z-[90]`} /* bottom: above the thumb bar */>
      <div className=" mx-auto max-w-md rounded-xl bg-stone-900 px-4 py-3 text-sm text-white shadow-2xl">{msg}</div>
    </div>
  )
  return { show, el }
}

export const deletedMessage = (o: DeleteOutcome) => (
  <>
    Deleted <b>{labelOf(o.deleted)}</b>.{' '}
    {o.replacedEmpty ? 'That was the last note, so here is a new empty one.' : <>Now showing <b>{labelOf(o.current)}</b>.</>}
  </>
)

export type ShellProps = { store: NotesStore }
