// PROTOTYPE variant C, "Two screens": the note and the notes list are separate full screens on a phone
// ("‹ Notes" goes back to the list, like a mail app). The list is a home screen of its own: a big search box,
// cards with a thumbnail of the first Image. "New note" floats bottom-left, opposite the editor's +.
// The attachments-and-links list is a full page pushed over the note. Delete confirms inline: tap twice.
// On a wide screen the list and the note sit side by side.
import { useState } from 'react'
import {
  AttachmentsAndLinks, Highlight, NoteBody, deletedMessage, firstImage, labelOf, previewOf, relTime, search, useToast, type ShellProps,
} from './shared'

export function VariantC({ store }: ShellProps) {
  const [screen, setScreen] = useState<'note' | 'list' | 'panel'>('note')
  const [menu, setMenu] = useState(false)
  const [armed, setArmed] = useState(false)
  const [q, setQ] = useState('')
  const toast = useToast()
  const note = store.current
  const rows = q.trim() ? search(store.notes, q) : store.notes.map((n) => ({ note: n, snippet: null }))
  const newNote = () => (store.create(), setScreen('note'), toast.show('New note'))

  const list = (
    <div className="min-w-0 px-4 pb-32 pt-6">
      <h1 className="mb-3 text-3xl font-bold">Notes</h1>
      <input className="mb-4 w-full rounded-xl bg-stone-200/70 px-4 py-3 text-lg outline-none" placeholder="🔍 Search" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim() && <p className="mb-2 text-sm text-stone-500">{rows.length} {rows.length === 1 ? 'note' : 'notes'} match</p>}
      <ul className="space-y-2">
        {rows.map(({ note: n, snippet }) => {
          const thumb = firstImage(n)
          return (
            <li key={n.id}>
              <button
                className={`flex w-full min-w-0 gap-3 rounded-xl bg-white p-3 text-left shadow-sm ring-1 ${n.id === note.id ? 'ring-sky-400' : 'ring-stone-200'}`}
                onClick={() => (store.open(n.id), setScreen('note'))}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold"><Highlight text={labelOf(n)} q={q.trim()} /></div>
                  <div className="line-clamp-2 text-sm text-stone-500">{snippet ?? previewOf(n)}</div>
                  <div className="mt-1 text-xs text-stone-400">{relTime(store.sort === 'edited' ? n.editedAt : n.createdAt)}</div>
                </div>
                {thumb && <img src={thumb.url} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )

  const noteScreen = (
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-40 flex items-center border-b bg-stone-50/95 px-2 py-1.5 backdrop-blur">
        <button className="rounded-lg px-2 py-2 text-sky-700 lg:invisible" onClick={() => setScreen('list')}>‹ Notes</button>
        <span className="flex-1" />
        <div className="relative">
          <button className="rounded-lg px-3 py-2 text-xl" onClick={() => (setMenu((m) => !m), setArmed(false))} aria-label="More">⋯</button>
          {menu && (
            <div className="absolute right-0 top-full z-50 w-64 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200">
              <button className="block w-full px-4 py-3 text-left" onClick={() => (setMenu(false), setScreen('panel'))}>📎 Attachments and links</button>
              <button className="block w-full border-t px-4 py-3 text-left" onClick={() => (setMenu(false), toast.show('Exporting PDF… (stub)'))}>📄 Export PDF</button>
              <button
                className={`block w-full border-t px-4 py-3 text-left ${armed ? 'bg-red-600 font-semibold text-white' : 'text-red-600'}`}
                onClick={() => {
                  if (!armed) return setArmed(true)
                  setMenu(false)
                  setArmed(false)
                  toast.show(deletedMessage(store.remove(note.id)))
                }}
              >
                {armed ? 'Tap again to delete for everyone' : '🗑 Delete note'}
              </button>
            </div>
          )}
        </div>
      </header>
      <NoteBody key={note.id} note={note} store={store} />
      <button className="fixed bottom-16 left-4 z-30 rounded-full bg-white px-5 py-4 font-semibold text-sky-700 shadow-xl ring-1 ring-stone-200 lg:left-[25rem]" onClick={newNote}>
        ✎ New note
      </button>
    </div>
  )

  if (screen === 'panel')
    return (
      <div className="mx-auto min-h-dvh max-w-2xl px-4 pb-24">
        <header className="sticky top-0 -mx-4 mb-3 flex items-center border-b bg-stone-50/95 px-2 py-1.5 backdrop-blur">
          <button className="rounded-lg px-2 py-2 text-sky-700" onClick={() => setScreen('note')}>‹ {labelOf(note)}</button>
        </header>
        <h1 className="mb-4 text-2xl font-bold">Attachments and links</h1>
        <AttachmentsAndLinks note={note} layout="page" />
        {toast.el}
      </div>
    )

  return (
    <div className="flex min-h-dvh">
      <aside className={`${screen === 'list' ? 'block w-full' : 'hidden'} lg:sticky lg:top-0 lg:block lg:h-dvh lg:w-96 lg:shrink-0 lg:overflow-y-auto lg:border-r`}>
        {list}
        <button className="fixed bottom-16 right-4 z-30 rounded-full bg-sky-600 px-5 py-4 font-semibold text-white shadow-xl lg:hidden" onClick={newNote}>
          ✎ New note
        </button>
      </aside>
      <div className={`${screen === 'note' ? 'flex' : 'hidden'} min-w-0 flex-1 lg:flex`}>{noteScreen}</div>
      {toast.el}
    </div>
  )
}
