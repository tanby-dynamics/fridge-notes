// The Current note in its editor, under the top bar. Saving it is the note
// session's job (editor/note-session.ts): autosave, merging a save refused as
// out of date, merging in changes made on another Device when the window gets
// focus, and typing kept in the browser until it's saved. This view wires the
// editor, the Clash dialog and the page's events to it, and keeps what's typed
// in a new Note before the server has made it.
import { creationDateLabel, noteLabel, type Attachment, type NoteText } from '@fridge-notes/shared'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { connection } from './api/connection'
import type { Note } from './api/notes'
import { ArchivedNotice } from './editor/ArchivedNotice'
import { useClashQuestion } from './editor/ClashDialog'
import { useFocusCheck } from './editor/focus-check'
import { createNoteSession, type NoteActions, type NoteSession } from './editor/note-session'
import { NoteEditor, type NoteEditorHandle } from './editor/NoteEditor'
import type { PendingNote } from './pending-note'

interface CurrentNoteProps {
  /** The Note shown. While the server is still making it, typing is kept, and saved once it's there. */
  pending: PendingNote
  /** Put the cursor in the Title straight away (a Note just made with New note). */
  autofocus: boolean
  /** Called after each autosave, so the notes list can catch up. */
  onSaved: () => void
  /** Called when a focus check merges another Device's changes into the editor. */
  onUpdatedElsewhere: () => void
  /** Called once when a save finds the Note deleted elsewhere; saving stops then. */
  onDeletedElsewhere: () => void
  /** It's an Archived note: the notice above the Title shows. */
  archived: boolean
  /** Called as each focus check begins; what it returns gets the server's word on whether it's archived or pinned. */
  onStatusCheck: () => (status: Pick<Note, 'archived' | 'pinned'>) => void
  /** The notice's Unarchive, with the label shown now. */
  onUnarchive: (label: string) => void
  /**
   * Renders the top bar with the live label, what the menu can ask of the
   * note session (saving now, a Revert), the ref of the slot under the header
   * for the Link pill, and the ref of the top bar's slot for the Insert menu.
   */
  topBar: (
    label: string,
    actions: NoteActions,
    belowRef: (el: HTMLDivElement | null) => void,
    insertRef: (el: HTMLDivElement | null) => void,
  ) => ReactNode
}

const EMPTY: NoteText = { title: null, body: '' }
const NO_ATTACHMENTS: readonly Attachment[] = []

export function CurrentNote({
  pending,
  autofocus,
  onSaved,
  onUpdatedElsewhere,
  onDeletedElsewhere,
  archived,
  onStatusCheck,
  onUnarchive,
  topBar,
}: CurrentNoteProps) {
  const { note, createdAt, id: pendingId, made } = pending
  const [initial] = useState<NoteText>(() => (note ? { title: note.title, body: note.body } : EMPTY))
  const [text, setText] = useState<NoteText>(initial)
  const latest = useRef(text)
  const [linkPillSlot, setLinkPillSlot] = useState<HTMLElement | null>(null)
  const [insertMenuSlot, setInsertMenuSlot] = useState<HTMLElement | null>(null)

  // The latest props, for a session that lives longer than a render.
  const callbacks = useRef({ onSaved, onUpdatedElsewhere, onDeletedElsewhere })
  callbacks.current = { onSaved, onUpdatedElsewhere, onDeletedElsewhere }
  const editor = useRef<NoteEditorHandle>(null)
  // A merge with Clashes asks which version to keep; typing waits meanwhile.
  const clashes = useClashQuestion()
  const { settle } = clashes
  const session = useRef<NoteSession | null>(null)
  // The session's actions for the menu, passed along as one bundle: a new one is added here and in the session only.
  const [actions] = useState<NoteActions>(() => ({
    flush: async (options) => session.current?.flush(options),
    revert: async (version) => {
      if (!session.current) throw new Error('the Note isn’t on the server yet')
      return session.current.revert(version)
    },
  }))
  const loaded = useRef(note)
  loaded.current = note
  const id = note?.id

  // One session for the Note once the server has it, for as long as this view shows it.
  useEffect(() => {
    const note = loaded.current
    if (id === undefined || !note) return
    const s = createNoteSession({
      loaded: note,
      // Typed while the server was still making the Note: saved now it's there.
      typed: latest.current === initial ? undefined : latest.current,
      show: (merge, serverCopy) => editor.current?.showMerge(merge, serverCopy.attachments),
      settle,
      onSaved: () => callbacks.current.onSaved(),
      onUpdatedElsewhere: () => callbacks.current.onUpdatedElsewhere(),
      onDeletedElsewhere: () => callbacks.current.onDeletedElsewhere(),
    })
    session.current = s
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => s.hide()
    // A save that failed while the server was down: retry it once it's back.
    const unsubscribe = connection.subscribe(() => {
      if (!connection.up) return
      if (s.pending) void s.flush()
      void s.mergeStored()
    })
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      session.current = null
      // Opening another Note unmounts this one: save what's pending first.
      void s.end()
    }
  }, [id, initial, settle])

  // Archiving or pinning elsewhere isn't a save: it's found at the same focus check.
  useFocusCheck(id, () => {
    const report = onStatusCheck()
    const s = session.current
    void s?.mergeStored()
    return (serverCopy) => {
      report(serverCopy)
      s?.takeIn(serverCopy).catch((err: unknown) => console.error('merging changes from elsewhere failed', err))
    }
  })

  // A new Note left (for another New note) before the server made it: what was
  // typed is saved once it has, by a session of its own with no editor. noteRef
  // is already the Note when it arrived instead, and the session above has it.
  const noteRef = useRef(note)
  noteRef.current = note
  useEffect(() => {
    if (note) return
    return () => {
      if (noteRef.current || latest.current === initial) return
      const typed = latest.current
      made
        .then((n) => createNoteSession({ loaded: n, typed, settle, onSaved: () => callbacks.current.onSaved() }).end())
        .catch((err: unknown) => console.error('saving a new note’s typing failed', err))
    }
  }, [note, made, initial, settle])

  const onChange = (t: NoteText) => {
    latest.current = t
    setText(t)
    session.current?.edited(t)
  }

  const label = noteLabel({ title: text.title, createdAt })

  return (
    <div className="min-h-svh">
      {topBar(
        label,
        actions,
        setLinkPillSlot,
        setInsertMenuSlot,
      )}
      <main className="mx-auto max-w-prose px-4 pb-40 pt-6">
        {archived && <ArchivedNotice onUnarchive={() => onUnarchive(label)} />}
        <NoteEditor
          noteId={pendingId}
          initial={initial}
          attachments={note?.attachments ?? NO_ATTACHMENTS}
          untitledLabel={creationDateLabel(createdAt)}
          onChange={onChange}
          ref={editor}
          autofocus={autofocus}
          linkPillSlot={linkPillSlot}
          insertMenuSlot={insertMenuSlot}
          paused={clashes.asking}
        />
      </main>
      {clashes.dialog}
    </div>
  )
}
