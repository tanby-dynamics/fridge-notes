// PROTOTYPE variant A, "Drawer": a slim top bar (☰ · New · ⋯). ☰ opens a left drawer holding search and the notes list;
// search filters the list in place. On a wide screen the drawer is a permanent sidebar. ⋯ is a dropdown;
// the attachments-and-links list is a centred sheet with three sections. Delete asks in a modal dialog.
import { useState } from 'react'
import {
  AttachmentsAndLinks, Highlight, NoteBody, deletedMessage, labelOf, previewOf, relTime, search, useToast, type ShellProps,
} from './shared'

export function VariantA({ store }: ShellProps) {
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const [panel, setPanel] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [q, setQ] = useState('')
  const toast = useToast()
  const note = store.current
  const hits = q.trim() ? search(store.notes, q) : null

  const list = (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex items-center gap-2 border-b p-3">
        <input
          className="min-w-0 flex-1 rounded-lg bg-stone-100 px-3 py-2 outline-none"
          placeholder="Search notes"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {q && <button className="text-sm text-stone-500" onClick={() => setQ('')}>Clear</button>}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {(hits ?? store.notes.map((n) => ({ note: n, snippet: null }))).map(({ note: n, snippet }) => (
          <li key={n.id}>
            <button
              className={`block w-full min-w-0 border-b px-4 py-3 text-left ${n.id === note.id ? 'bg-sky-50' : ''}`}
              onClick={() => (store.open(n.id), setDrawer(false))}
            >
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-semibold"><Highlight text={labelOf(n)} q={q.trim()} /></span>
                <span className="whitespace-nowrap text-xs text-stone-400">{relTime(store.sort === 'edited' ? n.editedAt : n.createdAt)}</span>
              </div>
              <div className="truncate text-sm text-stone-500">{snippet ?? previewOf(n)}</div>
            </button>
          </li>
        ))}
        {hits && hits.length === 0 && <li className="p-4 text-sm text-stone-400">No notes match “{q}”.</li>}
      </ul>
    </div>
  )

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-80 shrink-0 border-r bg-white lg:block">{list}</aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-40 flex items-center gap-1 border-b bg-stone-50/95 px-2 py-1.5 backdrop-blur">
          <button className="rounded-lg px-3 py-2 text-xl lg:hidden" onClick={() => setDrawer(true)} aria-label="Notes">☰</button>
          <span className="min-w-0 flex-1 truncate px-1 text-sm text-stone-500">{labelOf(note)}</span>
          <button className="rounded-lg px-3 py-2 font-semibold text-sky-700" onClick={() => (store.create(), toast.show('New note'))}>
            ✎ New
          </button>
          <div className="relative">
            <button className="rounded-lg px-3 py-2 text-xl" onClick={() => setMenu((m) => !m)} aria-label="More">⋯</button>
            {menu && (
              <div className="absolute right-0 top-full z-50 w-60 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200">
                <button className="block w-full px-4 py-3 text-left" onClick={() => (setMenu(false), setPanel(true))}>📎 Attachments and links</button>
                <button className="block w-full border-t px-4 py-3 text-left" onClick={() => (setMenu(false), toast.show('Exporting PDF… (stub)'))}>📄 Export PDF</button>
                <button className="block w-full border-t px-4 py-3 text-left text-red-600" onClick={() => (setMenu(false), setConfirm(true))}>🗑 Delete note</button>
              </div>
            )}
          </div>
        </header>
        <NoteBody key={note.id} note={note} store={store} />
      </div>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-[85%] max-w-sm bg-white shadow-2xl">{list}</div>
        </div>
      )}

      {panel && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setPanel(false)}>
          <div className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center">
              <h2 className="min-w-0 flex-1 truncate font-semibold">In “{labelOf(note)}”</h2>
              <button className="text-stone-500" onClick={() => setPanel(false)}>Done</button>
            </div>
            <AttachmentsAndLinks note={note} layout="sections" />
          </div>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <h2 className="mb-1 text-lg font-semibold">Delete this note?</h2>
            <p className="mb-4 text-sm text-stone-600">
              “{labelOf(note)}” and its Attachments will be gone for everyone. This can’t be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button className="rounded-lg px-4 py-2" onClick={() => setConfirm(false)}>Cancel</button>
              <button className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white" onClick={() => (setConfirm(false), toast.show(deletedMessage(store.remove(note.id))))}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {toast.el}
    </div>
  )
}
