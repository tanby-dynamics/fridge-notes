import { RESTORE_MODE_RULES } from '@fridge-notes/shared'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createNote, getLatestNote, getNote, unarchiveNote, type Note } from './api/notes'
import { CurrentNote } from './CurrentNote'
import { creatingNote, existingNote, madeNote, type PendingNote } from './pending-note'
import type { NoteActions } from './editor/note-session'
import { discardTextsOfDeletedNotes } from './editor/unsaved-text'
import { loadDeviceNote, rememberNote } from './remembered-note'
import { AppMenu } from './shell/AppMenu'
import { BackupRestoreDialog } from './shell/BackupRestoreDialog'
import { Drawer } from './shell/Drawer'
import { noteMenuItems } from './shell/note-menu-items'
import { NotesList } from './shell/NotesList'
import { ServerDownOverlay } from './shell/ServerDownOverlay'
import { TopBar } from './shell/TopBar'
import { useTheme } from './theme'
import { useNotesList } from './use-notes-list'
import { useSearch } from './use-search'
import { useToast } from './use-toast'

/** The Note in the editor, and the editor showing it. */
interface EditorSession {
  /** The editor's React key: new whenever a different Note (or a fresh copy of it) is shown, so each gets a fresh editor. */
  editorKey: number
  pending: PendingNote
  /** Made with New note. */
  isNew: boolean
  /** It's an Archived note, as this Device last heard: when loaded, after Unarchive here, or at a focus check. */
  archived: boolean
  /** It's a Pinned note, as this Device last heard: when loaded, after Pin to top, Unpin or Unarchive here, or at a focus check. */
  pinned: boolean
}

/** What the notice, the top bar and the ⋯ menu show of a Note, which another Device can change without it being an edit. */
type NoteStatus = Pick<Note, 'archived' | 'pinned'>

/** Said when a Note is found deleted elsewhere with typing in it unsaved. */
const DELETED_ELSEWHERE = 'This note was deleted elsewhere, so what you typed in it couldn’t be saved.'

/** A session showing a Note the server already has, in the editor `editorKey`. */
const existingSession = (editorKey: number, note: Note): EditorSession => ({
  editorKey,
  pending: existingNote(note),
  isNew: false,
  archived: note.archived,
  pinned: note.pinned,
})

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
  // A modal opened from the ⋯ menu, such as "Delete this note?", or from the app menu (Backup/Restore).
  const [dialog, setDialog] = useState<ReactNode>(null)
  const openDialog = useCallback(
    (render: (close: () => void) => ReactNode) => setDialog(render(() => setDialog(null))),
    [],
  )

  useEffect(() => {
    // Typing a tab left unsaved in a Note deleted since can't be saved now:
    // the Note this Device remembered, or any other.
    discardTextsOfDeletedNotes(getNote).then(
      (found) => found && showMessage(DELETED_ELSEWHERE),
      (err: unknown) => console.error('throwing away unsaved text of deleted notes failed', err),
    )
    loadDeviceNote().then(
      (note) => {
        rememberNote(note.id)
        // An Archived note still exists, so a Device that remembers one keeps showing it.
        setSession(existingSession(++editorKeys.current, note))
      },
      (err: unknown) => setError(String(err)),
    )
    refreshList()
  }, [refreshList, showMessage])

  const showNote = useCallback(
    (note: Note) => {
      rememberNote(note.id)
      setActionError(null)
      setSession(existingSession(++editorKeys.current, note))
      refreshList()
    },
    [refreshList],
  )
  // What this Device knows of whether the Note in the editor `editorKey` is archived or pinned.
  // Only the notice, the top bar and the ⋯ menu change: the editor and what's typed stay.
  const setStatus = useCallback((editorKey: number, { archived, pinned }: NoteStatus) => {
    setSession((s) =>
      s?.editorKey === editorKey && (s.archived !== archived || s.pinned !== pinned) ? { ...s, archived, pinned } : s,
    )
  }, [])
  // Counts this Device's own changes to whether a Note is archived or pinned,
  // so a check that began before one can't undo it with what it read.
  const statusChanges = useRef(0)
  const statusCheck = (editorKey: number) => () => {
    const begun = statusChanges.current
    return (status: NoteStatus) => {
      if (statusChanges.current === begun) setStatus(editorKey, status)
    }
  }
  // The Note in the editor `editorKey` is now pinned, or not: the top bar and
  // the ⋯ menu follow, and the notes list is reloaded so it moves. The editor stays.
  const pinnedChanged = (editorKey: number) => (pinned: boolean) => {
    statusChanges.current++
    setSession((s) => (s?.editorKey === editorKey ? { ...s, pinned } : s))
    refreshList()
  }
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
    setSession({ editorKey, pending: creatingNote(created), isNew: true, archived: false, pinned: false })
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
          (deviceNote) => {
            showNote(deviceNote)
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
      (latest) => {
        if (editorKeys.current !== editorKey) return
        showNote(latest)
        showMessage(DELETED_ELSEWHERE)
      },
      (err: unknown) =>
        setActionError(`This note was deleted elsewhere, and loading the Latest edited note failed: ${String(err)}`),
    )
  }

  // From the notice or the ⋯ menu: the Device stays on the Note, editor and all.
  const unarchive = (label: string) => {
    if (!note) return
    const { editorKey } = session
    // Before and after: a check that reads the Note while this is on its way may hear either.
    statusChanges.current++
    unarchiveNote(note.id).then(
      (unarchived) => {
        statusChanges.current++
        setStatus(editorKey, unarchived)
        showMessage(
          <>
            Unarchived <b>{label}</b>.
          </>,
        )
        refreshList()
      },
      (err: unknown) => setActionError(`Couldn’t unarchive this note: ${String(err)}`),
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
      appMenu={
        <AppMenu
          theme={theme}
          onThemeChange={setTheme}
          showArchived={list.showArchived}
          onShowArchivedChange={list.setShowArchived}
          onBackupRestore={() => {
            // On a phone the menu is in the drawer; the dialog replaces it, as opening a Note does.
            setDrawerOpen(false)
            openDialog((close) => (
              <BackupRestoreDialog
                onClose={close}
                onRestored={(mode) => {
                  // Replace everything deleted the Current note: show the Latest edited note, as after a Delete.
                  if (RESTORE_MODE_RULES[mode].deletesEverything) {
                    loadDeviceNote().then(showNote, (err: unknown) => setError(String(err)))
                    return
                  }
                  refreshList()
                  if (!note) return
                  // Replace if newer may have archived, unarchived, pinned or unpinned the Current note.
                  statusChanges.current++
                  getNote(note.id).then(statusCheck(session.editorKey)(), (err: unknown) =>
                    console.error('checking the current note after a restore failed', err),
                  )
                }}
              />
            ))
          }}
        />
      }
    />
  )
  // A new Note the server hasn't made yet has no actions: there's nothing to delete or export.
  const menuItems = (label: string, actions: NoteActions) =>
    note
      ? noteMenuItems({
          note,
          label,
          actions,
          showNote,
          openDialog,
          showMessage,
          showError: setActionError,
          archived: session.archived,
          unarchive: () => unarchive(label),
          pinned: session.pinned,
          pinnedChanged: pinnedChanged(session.editorKey),
        })
      : []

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
          onUpdatedElsewhere={() => showMessage('Updated with changes from another device.')}
          onDeletedElsewhere={() => deletedElsewhere(session.editorKey)}
          archived={session.archived}
          onStatusCheck={statusCheck(session.editorKey)}
          onUnarchive={unarchive}
          topBar={(label, actions, belowRef, insertRef) => (
            <TopBar
              label={label}
              pinned={session.pinned}
              belowRef={belowRef}
              insertRef={insertRef}
              onOpenList={() => setDrawerOpen(true)}
              onNew={newNote}
              menuItems={menuItems(label, actions)}
            />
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
