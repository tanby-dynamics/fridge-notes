// PROTOTYPE variant B, "Thumb bar": no top bar at all. Everything sits in a bottom toolbar within thumb reach:
// Notes · Search · New · Attach · More. The editor's floating + moves into the bar as "Attach".
// Notes, More, the attachments-and-links list (tabs) and the delete confirmation are bottom sheets.
// Search is its own full-screen view, results split into Title matches and text matches.
import { useState, type ReactNode } from 'react'
import {
  AttachmentsAndLinks, Highlight, NoteBody, deletedMessage, labelOf, previewOf, relTime, search, useToast, type ShellProps,
} from './shared'

function Sheet({ onClose, children, title }: { onClose: () => void; children: ReactNode; title?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-stone-300 sm:hidden" />
        {title && <div className="truncate px-4 pb-1 pt-3 font-semibold">{title}</div>}
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

export function VariantB({ store }: ShellProps) {
  const [sheet, setSheet] = useState<null | 'notes' | 'more' | 'panel' | 'confirm' | 'attach'>(null)
  const [searching, setSearching] = useState(false)
  const [q, setQ] = useState('')
  const toast = useToast('bottom')
  const note = store.current
  const hits = search(store.notes, q)
  const close = () => setSheet(null)

  const Bar = ({ icon, label, onClick, accent }: { icon: string; label: string; onClick: () => void; accent?: boolean }) => (
    <button className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${accent ? 'font-semibold text-sky-700' : 'text-stone-600'}`} onClick={onClick}>
      <span className={`text-xl leading-none ${accent ? 'flex h-9 w-9 items-center justify-center rounded-full bg-sky-600 text-white' : ''}`}>{icon}</span>
      {label}
    </button>
  )

  return (
    <div className="min-h-dvh">
      <NoteBody key={note.id} note={note} store={store} showFab={false} header={<div className="mb-2 pt-2 text-xs text-stone-400">edited {relTime(note.editedAt)}</div>} />

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:inset-x-auto sm:bottom-4 sm:left-1/2 sm:w-[28rem] sm:-translate-x-1/2 sm:rounded-2xl sm:border sm:shadow-xl">
        <div className="flex">
          <Bar icon="☰" label="Notes" onClick={() => setSheet('notes')} />
          <Bar icon="🔍" label="Search" onClick={() => setSearching(true)} />
          <Bar icon="＋" label="New" accent onClick={() => (store.create(), toast.show('New note'))} />
          <Bar icon="📎" label="Attach" onClick={() => setSheet('attach')} />
          <Bar icon="⋯" label="More" onClick={() => setSheet('more')} />
        </div>
      </nav>

      {sheet === 'notes' && (
        <Sheet onClose={close} title={`Notes · ${store.notes.length}`}>
          <ul>
            {store.notes.map((n) => (
              <li key={n.id}>
                <button className={`block w-full border-t px-4 py-3 text-left ${n.id === note.id ? 'bg-sky-50' : ''}`} onClick={() => (store.open(n.id), close())}>
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-semibold">{labelOf(n)}</span>
                    <span className="whitespace-nowrap text-xs text-stone-400">{relTime(store.sort === 'edited' ? n.editedAt : n.createdAt)}</span>
                  </div>
                  <div className="line-clamp-2 text-sm text-stone-500">{previewOf(n)}</div>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {sheet === 'attach' && (
        <Sheet onClose={close}>
          <button className="block w-full px-5 py-4 text-left" onClick={close}>🖼 Photo</button>
          <button className="block w-full border-t px-5 py-4 text-left" onClick={close}>📎 File</button>
        </Sheet>
      )}

      {sheet === 'more' && (
        <Sheet onClose={close} title={labelOf(note)}>
          <button className="block w-full border-t px-5 py-4 text-left" onClick={() => setSheet('panel')}>📎 Attachments and links</button>
          <button className="block w-full border-t px-5 py-4 text-left" onClick={() => (close(), toast.show('Exporting PDF… (stub)'))}>📄 Export PDF</button>
          <button className="block w-full border-t px-5 py-4 text-left text-red-600" onClick={() => setSheet('confirm')}>🗑 Delete note</button>
        </Sheet>
      )}

      {sheet === 'panel' && (
        <Sheet onClose={close} title={`In “${labelOf(note)}”`}>
          <div className="p-4 pt-2"><AttachmentsAndLinks note={note} layout="tabs" /></div>
        </Sheet>
      )}

      {sheet === 'confirm' && (
        <Sheet onClose={close}>
          <p className="px-5 pb-3 pt-4 text-center text-sm text-stone-600">
            Delete “{labelOf(note)}” for everyone? Its Attachments go too. This can’t be undone.
          </p>
          <button className="block w-full border-t py-4 font-semibold text-red-600" onClick={() => (close(), toast.show(deletedMessage(store.remove(note.id))))}>
            Delete note
          </button>
          <button className="block w-full border-t py-4" onClick={close}>Cancel</button>
        </Sheet>
      )}

      {searching && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white">
          <div className="flex items-center gap-2 border-b p-3">
            <input autoFocus className="min-w-0 flex-1 rounded-lg bg-stone-100 px-3 py-2 outline-none" placeholder="Search all notes" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="text-sky-700" onClick={() => (setSearching(false), setQ(''))}>Cancel</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {q.trim() === '' && <p className="p-4 text-sm text-stone-400">Searches Titles and text in every note.</p>}
            {q.trim() !== '' && hits.length === 0 && <p className="p-4 text-sm text-stone-400">No notes match “{q}”.</p>}
            {(['Title matches', 'In the text'] as const).map((group) => {
              const rows = hits.filter((h) => (group === 'Title matches' ? h.titleHit : !h.titleHit))
              if (!rows.length) return null
              return (
                <section key={group}>
                  <h3 className="bg-stone-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{group}</h3>
                  {rows.map(({ note: n, snippet }) => (
                    <button key={n.id} className="block w-full border-b px-4 py-3 text-left" onClick={() => (store.open(n.id), setSearching(false), setQ(''))}>
                      <div className="truncate font-semibold"><Highlight text={labelOf(n)} q={q.trim()} /></div>
                      {snippet && <div className="line-clamp-2 text-sm text-stone-500">{snippet}</div>}
                    </button>
                  ))}
                </section>
              )
            })}
          </div>
        </div>
      )}
      {toast.el}
    </div>
  )
}
