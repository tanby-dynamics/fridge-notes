// The Current note in its editor, under the top bar: it autosaves what's
// typed, merges a save refused as out of date with the server's copy and saves
// that (note-saver.ts), merges in changes made on another Device when the
// window gets focus, and keeps what's typed in a new Note before the server
// has made it.
import { creationDateLabel, noteLabel, type Attachment, type NoteText } from '@fridge-notes/shared'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { connection } from './api/connection'
import { saveNote, HttpError, type Note } from './api/notes'
import { createAutosaver } from './editor/autosave'
import { ArchivedNotice } from './editor/ArchivedNotice'
import { useFocusCheck } from './editor/changed-elsewhere'
import { useClashQuestion } from './editor/ClashDialog'
import { createNoteSaver } from './editor/note-saver'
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
  /** Called as each focus check begins; what it returns gets the server's word on whether it's archived. */
  onArchivedCheck: () => (archived: boolean) => void
  /** The notice's Unarchive, with the label shown now. */
  onUnarchive: (label: string) => void
  /**
   * Renders the top bar with the live label, a way to save now, the ref of
   * the slot under the header for the Link pill, and the ref of the top bar's
   * slot for the Insert menu.
   */
  topBar: (
    label: string,
    flush: () => Promise<void>,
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
  onArchivedCheck,
  onUnarchive,
  topBar,
}: CurrentNoteProps) {
  const { note, createdAt, id: pendingId, made } = pending
  const [initial] = useState<NoteText>(() => (note ? { title: note.title, body: note.body } : EMPTY))
  const [text, setText] = useState<NoteText>(initial)
  const latest = useRef(text)
  const [linkPillSlot, setLinkPillSlot] = useState<HTMLElement | null>(null)
  const [insertMenuSlot, setInsertMenuSlot] = useState<HTMLElement | null>(null)

  const deletedElsewhere = useRef(onDeletedElsewhere)
  deletedElsewhere.current = onDeletedElsewhere
  const updatedElsewhere = useRef(onUpdatedElsewhere)
  updatedElsewhere.current = onUpdatedElsewhere
  const editor = useRef<NoteEditorHandle>(null)
  // A merge with Clashes asks which version to keep; typing waits meanwhile.
  const clashes = useClashQuestion()
  // True while a merge goes into the editor: the saver saves it itself.
  const showingMerge = useRef(false)
  const loaded = useRef(note)
  loaded.current = note
  const id = note?.id
  // The saver merges and saves; the autosaver decides when. Both are for this Note as loaded.
  const saving = useMemo(() => {
    if (id === undefined || !loaded.current) return null
    const saver = createNoteSaver({
      loaded: loaded.current,
      send: (t, baseRevision, options) => saveNote(id, t, baseRevision, options),
      current: () => latest.current,
      settle: clashes.settle,
      show(merged, lineOfMine, serverCopy) {
        showingMerge.current = true
        try {
          if (editor.current) editor.current.showMerge(merged, lineOfMine, serverCopy.attachments)
          else latest.current = merged
        } finally {
          showingMerge.current = false
        }
      },
    })
    // Once a save finds the Note deleted elsewhere, nothing more is sent: retrying can't succeed.
    let gone = false
    const saved = async (run: () => Promise<Note>) => {
      if (gone) return
      try {
        await run()
      } catch (err) {
        if (!(err instanceof HttpError && err.status === 404)) throw err
        gone = true
        deletedElsewhere.current()
        return
      }
      onSaved()
    }
    const autosaver = createAutosaver((t: NoteText, options) => saved(() => saver.save(t, options)))
    // A focus check's copy of the Note, merged in between saves. A copy that
    // isn't newer than the last one this tab saved or merged is old news.
    const takeIn = (serverCopy: Note) =>
      autosaver.queue(async () => {
        if (gone || serverCopy.revision <= saver.base.revision) return
        updatedElsewhere.current()
        try {
          await saved(() => saver.catchUp(serverCopy))
        } catch (err) {
          // The merge is in the editor: save it with the next try.
          autosaver.change(latest.current)
          throw err
        }
      })
    return { saver, autosaver, takeIn }
  }, [id, onSaved, clashes.settle])
  const autosaver = saving?.autosaver ?? null

  // Archiving elsewhere isn't a save: it's found at the same focus check.
  useFocusCheck(id, () => {
    const report = onArchivedCheck()
    return (serverCopy) => {
      report(serverCopy.archived)
      saving?.takeIn(serverCopy).catch((err: unknown) => console.error('merging changes from elsewhere failed', err))
    }
  })

  useEffect(() => {
    if (!autosaver) return
    // Typed while the server was still making the Note: save it now it's there.
    if (latest.current !== initial) autosaver.change(latest.current)
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => {
      if (autosaver.pending) void autosaver.flush({ keepalive: true })
    }
    // A save that failed while the server was down: retry it once it's back.
    const unsubscribe = connection.subscribe(() => {
      if (connection.up && autosaver.pending) void autosaver.flush()
    })
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      // Opening another Note unmounts this one: save what's pending first.
      onHide()
      autosaver.dispose()
    }
  }, [autosaver, initial])

  // A new Note left (for another New note) before the server made it: what was
  // typed is saved once it has. noteRef is already the Note when it arrived
  // instead, and then the autosaver above has it.
  const noteRef = useRef(note)
  noteRef.current = note
  useEffect(() => {
    if (note) return
    return () => {
      if (noteRef.current || latest.current === initial) return
      const typed = latest.current
      // No one is left to merge with if this is refused, but the new Note has hardly been seen elsewhere.
      made
        .then((n) => saveNote(n.id, typed, n.revision))
        .then(onSaved, (err: unknown) => console.error('saving a new note’s typing failed', err))
    }
  }, [note, made, initial, onSaved])

  const onChange = (t: NoteText) => {
    latest.current = t
    setText(t)
    // A merge going in is saved by the saver. A change still waiting takes it
    // in, so the wait doesn't end in saving the text from before the merge.
    if (!showingMerge.current || autosaver?.pending) autosaver?.change(t)
  }

  const label = noteLabel({ title: text.title, createdAt })

  return (
    <div className="min-h-svh">
      {topBar(
        label,
        async () => autosaver?.flush(),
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
