import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createNote, getLatestNote, getNote, HttpError, type Note } from './api/notes'
import { CurrentNote } from './CurrentNote'
import { creatingNote, existingNote, madeNote, type PendingNote } from './pending-note'
import { rememberedNoteId, rememberNote } from './remembered-note'
import { AppMenu } from './shell/AppMenu'
import { Drawer } from './shell/Drawer'
import { noteMenuItems } from './shell/note-menu-items'
import { NotesList } from './shell/NotesList'
import { ServerDownOverlay } from './shell/ServerDownOverlay'
import { TopBar } from './shell/TopBar'
import { useTheme } from './theme'
import { useNotesList } from './use-notes-list'
import { useSearch } from './use-search'
import { useToast } from './use-toast'

/**
 * This Device's Current note: the Note it remembers, or the Latest edited note
 * when it remembers none or that Note no longer exists (silently: nothing is said).
 */
async function loadDeviceNote(): Promise<Note> {
  const id = rememberedNoteId()
  if (id !== null) {
    try {
      return await getNote(id)
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404)) throw err
    }
  }
  return getLatestNote()
}

/** The Note in the editor, and the editor showing it. */
interface EditorSession {
  /** The editor's React key: new whenever a different Note (or a reloaded copy) is shown, so each gets a fresh editor. */
  editorKey: number
  pending: PendingNote
  /** Made with New note. */
  isNew: boolean
}

/**
 * The app shell (prototype variant A, "Drawer"): the top bar and the Current
 * note, with the notes list as a drawer on phones and a sidebar on wide screens.
 */
export function App() {
  const [session, setSession] = useState<EditorSession | null>(null)
  const editorKeys = useRef(0)
  // Settles once the server has made the last new Note, so New notes are made in the order they were asked for.
  const creating = useRef<Promise<unknown>>(Promise.resolve())
  const list = useNotesList()
  const { refresh: refreshList } = list
  const { query, changeQuery } = useSearch(list)
  const { toast, showMessage } = useToast()
  const [theme, setTheme] = useTheme()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // A modal opened from the ⋯ menu, such as "Delete this note?".
  const [dialog, setDialog] = useState<ReactNode>(null)
  const openDialog = useCallback(
    (render: (close: () => void) => ReactNode) => setDialog(render(() => setDialog(null))),
    [],
  )

  useEffect(() => {
    loadDeviceNote().then(
      (note) => {
        rememberNote(note.id)
        setSession({ editorKey: ++editorKeys.current, pending: existingNote(note), isNew: false })
      },
      (err: unknown) => setError(String(err)),
    )
    refreshList()
  }, [refreshList])

  const showNote = useCallback(
    (note: Note) => {
      rememberNote(note.id)
      setActionError(null)
      setSession({ editorKey: ++editorKeys.current, pending: existingNote(note), isNew: false })
      refreshList()
    },
    [refreshList],
  )
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  if (error) return <p className="p-4 text-red-700 dark:text-red-400">Couldn’t load the note: {error}</p>
  // Loading the Current note waits for a server that's down, under the overlay.
  if (!session) return <ServerDownOverlay />
  const { note } = session.pending

  const openNote = (id: number) => {
    setDrawerOpen(false)
    if (id === note?.id) return
    getNote(id).then(showNote, (err: unknown) => setActionError(`Couldn’t open that note: ${String(err)}`))
  }
  // The new Note's editor opens at once, with the cursor in it, so typing
  // straight after the tap is kept. It saves once the server has made the Note.
  const newNote = () => {
    setDrawerOpen(false)
    setActionError(null)
    const editorKey = ++editorKeys.current
    // After any New note still being made.
    const created = creating.current.then(() => createNote())
    creating.current = created.catch(() => undefined)
    setSession({ editorKey, pending: creatingNote(created), isNew: true })
    created.then(
      (made) => {
        // Unless another Note is showing by now, it's this Device's Current note.
        if (editorKeys.current === editorKey) rememberNote(made.id)
        // The same editor, so what's been typed stays.
        setSession((s) => (s?.editorKey === editorKey ? { ...s, pending: madeNote(s.pending, made) } : s))
        refreshList()
      },
      (err: unknown) => {
        const message = `Couldn’t create a note: ${String(err)}`
        if (editorKeys.current !== editorKey) return setActionError(message)
        // Back to the Current note, fetched afresh: the one we left may have saved since.
        loadDeviceNote().then(
          (current) => {
            showNote(current)
            setActionError(message)
          },
          (e: unknown) => setError(String(e)),
        )
      },
    )
  }

  // A save found the Note in the editor `editorKey` deleted elsewhere: say so, and show
  // the Latest edited note instead, unless another Note is showing by now.
  const deletedElsewhere = (editorKey: number) => {
    getLatestNote().then(
      (current) => {
        if (editorKeys.current !== editorKey) return
        showNote(current)
        showMessage('This note was deleted elsewhere, so what you typed in it couldn’t be saved.')
      },
      (err: unknown) => setActionError(`This note was deleted elsewhere, and loading the Current note failed: ${String(err)}`),
    )
  }

  const notesList = (
    <NotesList
      notes={list.notes}
      currentId={note?.id ?? null}
      onOpen={openNote}
      query={query}
      onQueryChange={changeQuery}
      noMatches={list.noMatches}
      appMenu={<AppMenu theme={theme} onThemeChange={setTheme} />}
    />
  )
  // A new Note the server hasn't made yet has no actions: there's nothing to delete or export.
  const menuItems = (label: string, flush: () => Promise<void>) =>
    note ? noteMenuItems({ note, label, flush, showNote, openDialog, showMessage }) : []

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-80 shrink-0 border-r border-stone-200 bg-white lg:block dark:border-stone-800 dark:bg-stone-900">
        {notesList}
      </aside>
      {/* min-w-0 stops long content forcing sideways scroll. */}
      <div className="min-w-0 flex-1">
        <CurrentNote
          key={session.editorKey}
          pending={session.pending}
          autofocus={session.isNew}
          onSaved={refreshList}
          onReloaded={showNote}
          onDeletedElsewhere={() => deletedElsewhere(session.editorKey)}
          topBar={(label, banner, flush, belowRef, insertRef) => (
            <TopBar
              label={label}
              belowRef={belowRef}
              insertRef={insertRef}
              onOpenList={() => setDrawerOpen(true)}
              onNew={newNote}
              menuItems={menuItems(label, flush)}
            >
              {banner}
            </TopBar>
          )}
        />
        {actionError && (
          <p
            role="alert"
            className="fixed inset-x-3 bottom-3 z-[90] mx-auto max-w-md rounded-xl bg-red-700 px-4 py-3 text-sm text-white"
          >
            {actionError}
          </p>
        )}
      </div>
      <Drawer open={drawerOpen} onClose={closeDrawer}>
        {notesList}
      </Drawer>
      {dialog}
      {toast}
      <ServerDownOverlay />
    </div>
  )
}
