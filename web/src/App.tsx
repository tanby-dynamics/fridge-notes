import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  createNote,
  getCurrentNote,
  listNotes,
  saveNote,
  setCurrentNote,
  type Note,
  type NoteSummary,
} from './api/notes'
import { createAutosaver } from './editor/autosave'
import { NoteEditor } from './editor/NoteEditor'
import { creationDateLabel, noteLabel } from './note-label'
import type { NoteText } from './note-text/convert'
import { Drawer } from './shell/Drawer'
import { noteMenuItems } from './shell/note-menu-items'
import { NotesList } from './shell/NotesList'
import { TopBar } from './shell/TopBar'

/**
 * The app shell (prototype variant A, "Drawer"): the top bar and the Current
 * note, with the notes list as a drawer on phones and a sidebar on wide screens.
 */
export function App() {
  const [shown, setShown] = useState<{ note: Note; isNew: boolean } | null>(null)
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const refreshList = useCallback(() => {
    listNotes().then(setNotes, (err: unknown) => console.error('loading the notes list failed', err))
  }, [])

  useEffect(() => {
    getCurrentNote().then((note) => setShown({ note, isNew: false }), (err: unknown) => setError(String(err)))
    refreshList()
  }, [refreshList])

  const showNote = useCallback(
    (note: Note, isNew = false) => {
      setActionError(null)
      setShown({ note, isNew })
      refreshList()
    },
    [refreshList],
  )
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  if (error) return <p className="p-4 text-red-700">Couldn’t load the note: {error}</p>
  if (!shown) return null
  const { note } = shown

  const openNote = (id: number) => {
    setDrawerOpen(false)
    if (id === note.id) return
    setCurrentNote(id).then(showNote, (err: unknown) => setActionError(`Couldn’t open that note: ${String(err)}`))
  }
  const newNote = () => {
    setDrawerOpen(false)
    createNote().then(
      (created) => showNote(created, true),
      (err: unknown) => setActionError(`Couldn’t create a note: ${String(err)}`),
    )
  }

  const list = <NotesList notes={notes} currentId={note.id} onOpen={openNote} />
  const menuItems = noteMenuItems({ note, showNote, refreshList })

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-80 shrink-0 border-r border-stone-200 bg-white lg:block">
        {list}
      </aside>
      {/* min-w-0 stops long content forcing sideways scroll. */}
      <div className="min-w-0 flex-1">
        <CurrentNote
          key={note.id}
          note={note}
          autofocus={shown.isNew}
          onSaved={refreshList}
          topBar={(label) => (
            <TopBar label={label} onOpenList={() => setDrawerOpen(true)} onNew={newNote} menuItems={menuItems} />
          )}
        />
        {actionError && (
          <p role="alert" className="fixed inset-x-3 bottom-3 z-[90] mx-auto max-w-md rounded-xl bg-red-700 px-4 py-3 text-sm text-white">
            {actionError}
          </p>
        )}
      </div>
      <Drawer open={drawerOpen} onClose={closeDrawer}>
        {list}
      </Drawer>
    </div>
  )
}

interface CurrentNoteProps {
  note: Note
  /** Put the cursor in the Title straight away (a Note just made with ✎ New). */
  autofocus: boolean
  /** Called after each autosave, so the notes list can catch up. */
  onSaved: () => void
  /** Renders the top bar with the live label. */
  topBar: (label: string) => ReactNode
}

function CurrentNote({ note, autofocus, onSaved, topBar }: CurrentNoteProps) {
  const [text, setText] = useState<NoteText>({ title: note.title, body: note.body })

  const autosaver = useMemo(
    () => createAutosaver((t: NoteText) => saveNote(note.id, t).then(onSaved)),
    [note.id, onSaved],
  )

  useEffect(() => {
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => {
      if (autosaver.pending) void autosaver.flush()
    }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      // Opening another Note unmounts this one: save what's pending first.
      onHide()
      autosaver.dispose()
    }
  }, [autosaver])

  const onChange = (t: NoteText) => {
    setText(t)
    autosaver.change(t)
  }

  return (
    <div className="min-h-svh">
      {topBar(noteLabel({ title: text.title, createdAt: note.createdAt }))}
      <main className="mx-auto max-w-prose px-4 pb-40 pt-6">
        <NoteEditor
          initial={{ title: note.title, body: note.body }}
          untitledLabel={creationDateLabel(note.createdAt)}
          onChange={onChange}
          autofocus={autofocus}
        />
      </main>
    </div>
  )
}
