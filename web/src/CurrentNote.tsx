// The Current note in its editor, under the top bar: it autosaves what's
// typed, merges a save refused as out of date with the server's copy and saves
// that (note-saver.ts), says when the Note changed elsewhere and reloads it,
// and keeps what's typed in a new Note before the server has made it. Typing
// not saved yet is kept in the browser too, and what other tabs left unsaved
// is merged in when the Note opens, gets focus or the server is back
// (unsaved-text.ts).
import { creationDateLabel, noteLabel, type Attachment, type NoteText } from '@fridge-notes/shared'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { connection } from './api/connection'
import { getNote, saveNote, HttpError, type Note } from './api/notes'
import { createAutosaver } from './editor/autosave'
import { ArchivedNotice } from './editor/ArchivedNotice'
import { ChangedElsewhereBanner } from './editor/ChangedElsewhereBanner'
import { useChangedElsewhere } from './editor/changed-elsewhere'
import { createNoteSaver } from './editor/note-saver'
import { NoteEditor, type NoteEditorHandle } from './editor/NoteEditor'
import { mergeStoredTexts, unsavedText } from './editor/unsaved-text'
import type { PendingNote } from './pending-note'

interface CurrentNoteProps {
  /** The Note shown. While the server is still making it, typing is kept, and saved once it's there. */
  pending: PendingNote
  /** Put the cursor in the Title straight away (a Note just made with New note). */
  autofocus: boolean
  /** Called after each autosave, so the notes list can catch up. */
  onSaved: () => void
  /** Called with the server's copy after Reload. */
  onReloaded: (fresh: Note) => void
  /** Called once when a save finds the Note deleted elsewhere; saving stops then. */
  onDeletedElsewhere: () => void
  /** It's an Archived note: the notice above the Title shows. */
  archived: boolean
  /** Called as each focus check begins; what it returns gets the server's word on whether it's archived. */
  onArchivedCheck: () => (archived: boolean) => void
  /** The notice's Unarchive, with the label shown now. */
  onUnarchive: (label: string) => void
  /**
   * Renders the top bar with the live label, the banner (if any) under it, a
   * way to save now, the ref of the slot under the header for the Link pill,
   * and the ref of the top bar's slot for the Insert menu.
   */
  topBar: (
    label: string,
    banner: ReactNode,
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
  onReloaded,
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
  const [reloading, setReloading] = useState(false)
  const [linkPillSlot, setLinkPillSlot] = useState<HTMLElement | null>(null)
  const [insertMenuSlot, setInsertMenuSlot] = useState<HTMLElement | null>(null)
  // Archiving elsewhere isn't a save: it's found at the focus check, with the revision.
  const { stale, watch } = useChangedElsewhere(note, () => {
    const report = onArchivedCheck()
    return (serverCopy) => report(serverCopy.archived)
  })

  const deletedElsewhere = useRef(onDeletedElsewhere)
  deletedElsewhere.current = onDeletedElsewhere
  const editor = useRef<NoteEditorHandle>(null)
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
      show(merged, lineOfMine, serverCopy) {
        watch.caughtUp(serverCopy.revision)
        showingMerge.current = true
        try {
          if (editor.current) editor.current.showMerge(merged, lineOfMine, serverCopy.attachments)
          else latest.current = merged
        } finally {
          showingMerge.current = false
        }
      },
    })
    // What's typed and not saved yet, kept in the browser until a save goes
    // through, in case the tab closes first (unsaved-text.ts).
    const unsaved = unsavedText(id)
    // Once a save finds the Note deleted elsewhere, nothing more is sent: retrying can't succeed.
    let gone = false
    const deleted = () => {
      gone = true
      unsaved.clear()
      deletedElsewhere.current()
    }
    // After a save: the copy goes, unless more typing is still waiting.
    const saved = () => {
      if (autosaver.pending) unsaved.keep(saver.base, latest.current)
      else unsaved.clear()
      onSaved()
    }
    const autosaver = createAutosaver(async (t: NoteText, options) => {
      if (gone) return
      try {
        await watch.save(() => saver.save(t, options))
      } catch (err) {
        if (!(err instanceof HttpError && err.status === 404)) throw err
        return deleted()
      }
      saved()
    })
    const change = (t: NoteText) => {
      unsaved.keep(saver.base, t)
      autosaver.change(t)
    }
    // Text other tabs left unsaved (closed during an outage, or as a save was
    // refused) is merged into the server's copy and saved, then into the editor.
    let merging = Promise.resolve()
    const mergeStored = () => {
      merging = merging
        .then(async () => {
          if (gone) return
          const merged = await mergeStoredTexts(id, {
            getNote: () => getNote(id),
            send: (t, baseRevision) => saveNote(id, t, baseRevision),
            settle: saver.settle,
            except: unsaved,
          })
          if (merged === undefined) return
          if (merged === 'deleted') return deleted()
          await watch.save(async () => {
            // So the editor's own save waiting doesn't race this one.
            if (autosaver.pending) await autosaver.flush()
            return saver.catchUp(merged)
          })
          saved()
        })
        .catch((err: unknown) => console.error('merging unsaved text failed', err))
    }
    return { saver, autosaver, unsaved, change, mergeStored }
  }, [id, watch, onSaved])
  const autosaver = saving?.autosaver ?? null

  useEffect(() => {
    if (!saving) return
    const { autosaver, change, mergeStored } = saving
    // Typed while the server was still making the Note: save it now it's there.
    if (latest.current !== initial) change(latest.current)
    mergeStored()
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => {
      if (autosaver.pending) void autosaver.flush({ keepalive: true })
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') mergeStored()
    }
    // A save that failed while the server was down: retry it once it's back.
    const unsubscribe = connection.subscribe(() => {
      if (!connection.up) return
      if (autosaver.pending) void autosaver.flush()
      mergeStored()
    })
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('focus', mergeStored)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('focus', mergeStored)
      document.removeEventListener('visibilitychange', onVisible)
      // Opening another Note unmounts this one: save what's pending first.
      onHide()
      autosaver.dispose()
    }
  }, [saving, initial])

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
      // Kept in the browser and merged with the server's copy like a closed tab's,
      // since no editor is left to merge it if someone saved the new Note first.
      made
        .then((n) => {
          unsavedText(n.id).keep({ text: { title: n.title, body: n.body }, revision: n.revision }, typed)
          return mergeStoredTexts(n.id, {
            getNote: () => getNote(n.id),
            send: (t, baseRevision) => saveNote(n.id, t, baseRevision),
          })
        })
        .then(onSaved, (err: unknown) => console.error('saving a new note’s typing failed', err))
    }
  }, [note, made, initial, onSaved])

  const onChange = (t: NoteText) => {
    latest.current = t
    setText(t)
    // A merge going in is saved by the saver. A change still waiting takes it
    // in, so the wait doesn't end in saving the text from before the merge.
    if (!showingMerge.current || autosaver?.pending) saving?.change(t)
  }

  // Reload takes the server's copy: unsaved typing here is dropped, not saved over it.
  const reload = async () => {
    if (!note || !autosaver) return
    setReloading(true)
    try {
      await autosaver.discard()
      saving?.unsaved.clear()
      onReloaded(await getNote(note.id))
    } catch (err) {
      console.error('reload failed', err)
      setReloading(false)
    }
  }

  const label = noteLabel({ title: text.title, createdAt })

  return (
    <div className="min-h-svh">
      {topBar(
        label,
        stale && <ChangedElsewhereBanner onReload={() => void reload()} reloading={reloading} />,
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
        />
      </main>
    </div>
  )
}
