import type { NoteText } from '@fridge-notes/shared'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  createNote,
  getCurrentNote,
  getNote,
  listNotes,
  saveNote,
  searchNotes,
  setCurrentNote,
  HttpError,
  type Note,
  type NoteSummary,
  type SearchResult,
} from './api/notes'
import type { Attachment } from './api/attachments'
import { createAutosaver } from './editor/autosave'
import { ChangedElsewhereBanner } from './editor/ChangedElsewhereBanner'
import { useChangedElsewhere } from './editor/changed-elsewhere'
import { NoteEditor } from './editor/NoteEditor'
import { creationDateLabel, noteLabel } from './note-label'
import { Drawer } from './shell/Drawer'
import { noteMenuItems } from './shell/note-menu-items'
import { NotesList } from './shell/NotesList'
import { TopBar } from './shell/TopBar'

/** How long typing in the search box has to pause before it searches. */
const SEARCH_DEBOUNCE_MS = 150
/** How long a message (such as "Deleted …") stays up. */
const MESSAGE_MS = 4000

/** The Note in the editor, and the editor showing it. */
interface EditorSession {
  /** The editor's React key: new whenever a different Note (or a reloaded copy) is shown, so each gets a fresh editor. */
  editorKey: number
  /** `null` while the server is still making a ✎ New Note. */
  note: Note | null
  /** The Note's id, or the promise of it while the server is making it. */
  noteId: number | Promise<number>
  createdAt: string
  /** Made with ✎ New. */
  isNew: boolean
}

/**
 * The app shell (prototype variant A, "Drawer"): the top bar and the Current
 * note, with the notes list as a drawer on phones and a sidebar on wide screens.
 */
export function App() {
  const [session, setSession] = useState<EditorSession | null>(null)
  const editorKeys = useRef(0)
  // Settles once the server has made the last ✎ New Note, so opening another
  // Note can't be overtaken by that one becoming the Current note.
  const creating = useRef<Promise<unknown>>(Promise.resolve())
  // The rows shown and the search they answer ('' for every Note).
  const [listed, setListed] = useState<{ query: string; notes: Array<NoteSummary | SearchResult> }>({
    query: '',
    notes: [],
  })
  const [query, setQuery] = useState('')
  const latestQuery = useRef('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // A modal opened from the ⋯ menu, such as "Delete this note?".
  const [dialog, setDialog] = useState<ReactNode>(null)
  const openDialog = useCallback(
    (render: (close: () => void) => ReactNode) => setDialog(render(() => setDialog(null))),
    [],
  )
  // A short message at the top; each new one restarts the timer.
  const [message, setMessage] = useState<ReactNode>(null)
  const messageTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const showMessage = useCallback((m: ReactNode) => {
    setMessage(m)
    clearTimeout(messageTimer.current)
    messageTimer.current = setTimeout(() => setMessage(null), MESSAGE_MS)
  }, [])
  useEffect(() => () => clearTimeout(messageTimer.current), [])

  // Lists every Note, or the search results while something is typed in the
  // search box. A response for a search that's since changed is dropped.
  const refreshList = useCallback(() => {
    const q = latestQuery.current.trim()
    const rows: Promise<Array<NoteSummary | SearchResult>> = q ? searchNotes(q) : listNotes()
    rows.then(
      (notes) => {
        if (latestQuery.current.trim() === q) setListed({ query: q, notes })
      },
      (err: unknown) => console.error('loading the notes list failed', err),
    )
  }, [])

  // Searching waits until typing pauses.
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const changeQuery = useCallback(
    (q: string) => {
      setQuery(q)
      latestQuery.current = q
      clearTimeout(searchTimer.current)
      searchTimer.current = setTimeout(refreshList, SEARCH_DEBOUNCE_MS)
    },
    [refreshList],
  )
  useEffect(() => () => clearTimeout(searchTimer.current), [])

  useEffect(() => {
    getCurrentNote().then(
      (note) => setSession({ editorKey: ++editorKeys.current, note, noteId: note.id, createdAt: note.createdAt, isNew: false }),
      (err: unknown) => setError(String(err)),
    )
    refreshList()
  }, [refreshList])

  const showNote = useCallback(
    (note: Note) => {
      setActionError(null)
      setSession({ editorKey: ++editorKeys.current, note, noteId: note.id, createdAt: note.createdAt, isNew: false })
      refreshList()
    },
    [refreshList],
  )
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  if (error) return <p className="p-4 text-red-700">Couldn’t load the note: {error}</p>
  if (!session) return null
  const { note } = session

  const openNote = (id: number) => {
    setDrawerOpen(false)
    if (id === note?.id) return
    creating.current
      .then(() => setCurrentNote(id))
      .then(showNote, (err: unknown) => setActionError(`Couldn’t open that note: ${String(err)}`))
  }
  // The new Note's editor opens at once, with the cursor in it, so typing
  // straight after the tap is kept. It saves once the server has made the Note.
  const newNote = () => {
    setDrawerOpen(false)
    setActionError(null)
    const editorKey = ++editorKeys.current
    // After any ✎ New still being made, so the server makes the last one the Current note.
    const created = creating.current.then(() => createNote())
    creating.current = created.catch(() => undefined)
    // Uploads started before the Note exists wait for its id (and fail with it).
    const noteId = created.then((made) => made.id)
    noteId.catch(() => {})
    setSession({ editorKey, note: null, noteId, createdAt: new Date().toISOString(), isNew: true })
    created.then(
      (made) => {
        // The same editor, so what's been typed stays.
        setSession((s) => (s?.editorKey === editorKey ? { ...s, note: made, createdAt: made.createdAt } : s))
        refreshList()
      },
      (err: unknown) => {
        const message = `Couldn’t create a note: ${String(err)}`
        if (editorKeys.current !== editorKey) return setActionError(message)
        // Back to the Current note, fetched afresh: the one we left may have saved since.
        getCurrentNote().then(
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
  // the server's Current note instead, unless another Note is showing by now.
  const deletedElsewhere = (editorKey: number) => {
    getCurrentNote().then(
      (current) => {
        if (editorKeys.current !== editorKey) return
        showNote(current)
        showMessage('This note was deleted elsewhere, so what you typed in it couldn’t be saved.')
      },
      (err: unknown) => setActionError(`This note was deleted elsewhere, and loading the Current note failed: ${String(err)}`),
    )
  }

  const list = (
    <NotesList
      notes={listed.notes}
      currentId={note?.id ?? null}
      onOpen={openNote}
      query={query}
      onQueryChange={changeQuery}
      noMatches={listed.query !== '' && listed.notes.length === 0}
    />
  )
  // A ✎ New Note the server hasn't made yet has no actions: there's nothing to delete or export.
  const menuItems = (label: string, flush: () => Promise<void>) =>
    note ? noteMenuItems({ note, label, flush, showNote, refreshList, openDialog, showMessage }) : []

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-80 shrink-0 border-r border-stone-200 bg-white lg:block">
        {list}
      </aside>
      {/* min-w-0 stops long content forcing sideways scroll. */}
      <div className="min-w-0 flex-1">
        <CurrentNote
          key={session.editorKey}
          note={note}
          noteId={session.noteId}
          createdAt={session.createdAt}
          autofocus={session.isNew}
          onSaved={refreshList}
          onReloaded={showNote}
          onDeletedElsewhere={() => deletedElsewhere(session.editorKey)}
          topBar={(label, banner, flush, belowRef) => (
            <TopBar
              label={label}
              belowRef={belowRef}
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
        {list}
      </Drawer>
      {dialog}
      {message && (
        <div className="pointer-events-none fixed inset-x-3 top-3 z-[90]">
          <p
            role="status"
            className="mx-auto max-w-md rounded-xl bg-stone-900 px-4 py-3 text-sm text-white shadow-2xl [overflow-wrap:anywhere]"
          >
            {message}
          </p>
        </div>
      )}
    </div>
  )
}

interface CurrentNoteProps {
  /** `null` while the server is still making it: typing is kept, and saved once it's there. */
  note: Note | null
  /** The Note's id, or the promise of it while the server is making it. */
  noteId: number | Promise<number>
  createdAt: string
  /** Put the cursor in the Title straight away (a Note just made with ✎ New). */
  autofocus: boolean
  /** Called after each autosave, so the notes list can catch up. */
  onSaved: () => void
  /** Called with the server's copy after Reload. */
  onReloaded: (fresh: Note) => void
  /** Called once when a save finds the Note deleted elsewhere; saving stops then. */
  onDeletedElsewhere: () => void
  /**
   * Renders the top bar with the live label, the banner (if any) under it, a
   * way to save now, and the ref of the slot under the header for the Link pill.
   */
  topBar: (label: string, banner: ReactNode, flush: () => Promise<void>, belowRef: (el: HTMLDivElement | null) => void) => ReactNode
}

const EMPTY: NoteText = { title: null, body: '' }
const NO_ATTACHMENTS: readonly Attachment[] = []

function CurrentNote({
  note,
  noteId,
  createdAt,
  autofocus,
  onSaved,
  onReloaded,
  onDeletedElsewhere,
  topBar,
}: CurrentNoteProps) {
  const [initial] = useState<NoteText>(() => (note ? { title: note.title, body: note.body } : EMPTY))
  const [text, setText] = useState<NoteText>(initial)
  const latest = useRef(text)
  const [reloading, setReloading] = useState(false)
  const [linkPillSlot, setLinkPillSlot] = useState<HTMLElement | null>(null)
  const { stale, watch } = useChangedElsewhere(note)

  const deletedElsewhere = useRef(onDeletedElsewhere)
  deletedElsewhere.current = onDeletedElsewhere
  const id = note?.id
  const autosaver = useMemo(() => {
    if (id === undefined) return null
    // Once a save finds the Note deleted elsewhere, nothing more is sent: retrying can't succeed.
    let gone = false
    return createAutosaver(async (t: NoteText, options) => {
      if (gone) return
      try {
        await watch.save(() => saveNote(id, t, options))
      } catch (err) {
        if (!(err instanceof HttpError && err.status === 404)) throw err
        gone = true
        deletedElsewhere.current()
        return
      }
      onSaved()
    })
  }, [id, watch, onSaved])

  useEffect(() => {
    if (!autosaver) return
    // Typed while the server was still making the Note: save it now it's there.
    if (latest.current !== initial) autosaver.change(latest.current)
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => {
      if (autosaver.pending) void autosaver.flush({ keepalive: true })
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
  }, [autosaver, initial])

  // A ✎ New Note left (for another ✎ New) before the server made it: what was
  // typed is saved once it has. noteRef is already the Note when it arrived
  // instead, and then the autosaver above has it.
  const noteRef = useRef(note)
  noteRef.current = note
  useEffect(() => {
    if (note) return
    return () => {
      if (noteRef.current || latest.current === initial) return
      const typed = latest.current
      Promise.resolve(noteId)
        .then((id) => saveNote(id, typed))
        .then(onSaved, (err: unknown) => console.error('saving a new note’s typing failed', err))
    }
  }, [note, noteId, initial, onSaved])

  const onChange = (t: NoteText) => {
    latest.current = t
    setText(t)
    autosaver?.change(t)
  }

  // Reload takes the server's copy: unsaved typing here is dropped, not saved over it.
  const reload = async () => {
    if (!note || !autosaver) return
    setReloading(true)
    try {
      await autosaver.discard()
      onReloaded(await getNote(note.id))
    } catch (err) {
      console.error('reload failed', err)
      setReloading(false)
    }
  }

  return (
    <div className="min-h-svh">
      {topBar(
        noteLabel({ title: text.title, createdAt }),
        stale && <ChangedElsewhereBanner onReload={() => void reload()} reloading={reloading} />,
        async () => autosaver?.flush(),
        setLinkPillSlot,
      )}
      <main className="mx-auto max-w-prose px-4 pb-40 pt-6">
        <NoteEditor
          noteId={noteId}
          initial={initial}
          attachments={note?.attachments ?? NO_ATTACHMENTS}
          untitledLabel={creationDateLabel(createdAt)}
          onChange={onChange}
          autofocus={autofocus}
          linkPillSlot={linkPillSlot}
        />
      </main>
    </div>
  )
}
