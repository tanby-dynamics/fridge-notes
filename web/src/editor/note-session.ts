// Saving one Note while its editor is open (ADR 0005): the controller the
// Current note's view wires its editor to. It autosaves what's typed, merges
// a save refused as out of date with the server's copy and saves that
// (note-saver.ts), takes in the copies focus checks bring, keeps unsaved
// typing in the browser and merges in what other tabs left there
// (unsaved-text.ts), and stops once a save finds the Note deleted elsewhere.
import { sameText, textOf, type NoteText } from '@fridge-notes/shared'
import { HttpError, noteServer, type Note, type NoteServer } from '../api/notes'
import { mergeNote } from '../note-text/merge'
import { createAutosaver, type SaveOptions } from './autosave'
import { baseOf, createNoteSaver, keepBoth, type SettleClashes } from './note-saver'
import type { MergeToShow } from './show-merge'
import { mergeStoredTexts, unsavedText, type CopyLocks, type UnsavedTextStorage } from './unsaved-text'

export interface NoteSessionOptions {
  /** The Note as it was loaded (or made). */
  loaded: Note
  /** Typed before the session began, such as while the server was making a new Note. */
  typed?: NoteText
  /** The Note on the server. By default, the app's (api/notes.ts). */
  server?: NoteServer
  /**
   * Puts a merge in the editor, in place of `merge.mine`. The editor's
   * change comes back through `edited`. Without one (no editor is left),
   * the merge is only what's saved.
   */
  show?: (merge: MergeToShow, serverCopy: Note) => void
  /** Settles a merge's Clashes, such as by asking (ClashDialog.tsx). Keep both by default. */
  settle?: SettleClashes
  /** After each save that went through. */
  onSaved?: () => void
  /** As a focus check's copy, newer than this tab's, goes into the editor. */
  onUpdatedElsewhere?: () => void
  /** Once, when a save finds the Note deleted elsewhere. Nothing more is saved then. */
  onDeletedElsewhere?: () => void
  /** Where unsaved text is kept: local storage by default. */
  storage?: UnsavedTextStorage
  /** This tab's locks on kept text (unsaved-text.ts tabLocks) by default. */
  locks?: CopyLocks
  /** How long typing waits to be saved; autosave.ts's delay by default. */
  delayMs?: number
}

export interface NoteSession {
  /** What the editor holds. */
  readonly text: NoteText
  /** True while typing is waiting to be saved. */
  readonly pending: boolean
  /** The editor's text changed: typing, an upload finishing, or a merge going in. */
  edited(text: NoteText): void
  /** Saves what's waiting now. */
  flush(options?: SaveOptions): Promise<void>
  /** A focus check's copy of the Note, merged in between saves. One no newer than this tab's is old news. */
  takeIn(serverCopy: Note): Promise<void>
  /** Merges in the text other tabs left unsaved (closed during an outage, or as a save was refused). */
  mergeStored(): Promise<void>
  /**
   * Makes a Version's Title and text the Note's (ADR 0006): sends the typing
   * waiting first, then puts the Version in the editor and saves it as any
   * save is, from the current revision, saying it's a Revert. Refused as out
   * of date, it's merged by line like typing. Rejects, changing nothing, when
   * the typing waiting can't be sent.
   */
  revert(version: NoteText): Promise<RevertOutcome>
  /** The tab is hidden or closing: a last-chance save of what's waiting. */
  hide(): void
  /**
   * The editor has gone: saves what's waiting, then lets the unsaved copy go.
   * A Clash found from now on can't be asked about, so it's Keep both.
   */
  end(): Promise<void>
}

/**
 * How a Revert went: saved; in the editor but not saved yet, to be saved
 * with the next try, as typing is, and that save still saying it's a Revert;
 * or not done, because the Note was deleted elsewhere.
 */
export type RevertOutcome = 'saved' | 'unsaved' | 'deleted'

/**
 * What the Current note's menu can ask of its session, in one bundle that
 * App and the menu pass along as it is.
 */
export type NoteActions = Pick<NoteSession, 'flush' | 'revert'>

/**
 * The editor's text replaced outright by `text`, for showMerge. Merged as
 * another save's text onto an unchanged base, the result is just `text`, and
 * the merge maps the cursor's line across.
 */
function replacing(mine: NoteText, text: NoteText): MergeToShow {
  const merge = mergeNote(mine, mine, text)
  return { text, mine, lineOfMine: (line) => merge.lineOfMine('both', line) }
}

export function createNoteSession({
  loaded,
  typed,
  server = noteServer(loaded.id),
  show,
  settle = keepBoth,
  onSaved = () => {},
  onUpdatedElsewhere = () => {},
  onDeletedElsewhere = () => {},
  storage,
  locks,
  delayMs,
}: NoteSessionOptions): NoteSession {
  let latest: NoteText = textOf(loaded)
  let ended = false
  // True while a merge goes into the editor: the saver saves it itself.
  let showing = false
  // Once a save finds the Note deleted elsewhere, nothing more is sent: retrying can't succeed.
  let gone = false

  // A Clash found once the editor has gone can't be asked about: it's Keep both, as closing the dialog is.
  const settleOrKeepBoth: SettleClashes = (merge) => (ended ? 'both' : settle(merge))
  // What's typed and not saved yet, kept in the browser until a save goes
  // through, in case the tab closes first (unsaved-text.ts).
  const unsaved = unsavedText(loaded.id, { storage, locks })
  const saver = createNoteSaver({
    base: baseOf(loaded),
    send(t, baseRevision, options) {
      // Recorded with the kept text first: the tab may close before the answer comes.
      unsaved.keep(saver.base, latest, { saveId: options.saveId, text: t })
      return server.send(t, baseRevision, options)
    },
    current: () => latest,
    settle: settleOrKeepBoth,
    show: showInEditor,
  })
  // Puts text the saver saves itself in the editor, a merge or a Revert.
  function showInEditor(merge: MergeToShow, serverCopy: Note) {
    showing = true
    try {
      // The editor's change, as it comes back through `edited`, replaces it.
      latest = merge.text
      if (show && !ended) show(merge, serverCopy)
    } finally {
      showing = false
    }
  }
  const deleted = () => {
    gone = true
    unsaved.clear()
    onDeletedElsewhere()
  }
  const saved = async (run: () => Promise<Note>) => {
    if (gone) return
    try {
      await run()
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404)) throw err
      return deleted()
    }
    // The kept copy goes, unless more typing is still waiting.
    if (autosaver.pending) unsaved.keep(saver.base, latest)
    else unsaved.clear()
    onSaved()
  }
  const autosaver = createAutosaver((t: NoteText, options) => saved(() => saver.save(t, options)), {
    delayMs,
    // A save can fail after merging, with the merge in the editor and the
    // base moved on to the copy it merged with: what's tried again is the
    // editor's text, which goes with that base, never the text from before.
    retry: () => latest,
  })
  const change = (t: NoteText) => {
    unsaved.keep(saver.base, t)
    autosaver.change(t)
  }

  const session: NoteSession = {
    get text() {
      return latest
    },
    get pending() {
      return autosaver.pending
    },
    edited(t) {
      latest = t
      // A merge going in is saved by the saver. A change still waiting takes it
      // in, so the wait doesn't end in saving the text from before the merge.
      if (!showing || autosaver.pending) change(t)
    },
    flush: (options) => autosaver.flush(options),
    takeIn: (serverCopy) =>
      autosaver.queue(async () => {
        if (gone || serverCopy.revision <= saver.base.revision) return
        onUpdatedElsewhere()
        try {
          await saved(() => saver.catchUp(serverCopy))
        } catch (err) {
          // The merge is in the editor: save it with the next try.
          change(latest)
          throw err
        }
      }),
    mergeStored: () =>
      autosaver
        .queue(async () => {
          if (gone) return
          // This editor's own copy is held, so it's left alone: the editor saves it itself.
          const merged = await mergeStoredTexts(loaded.id, { storage, locks, server, settle: settleOrKeepBoth })
          if (merged === undefined) return
          if (merged === 'deleted') return deleted()
          await saved(() => saver.catchUp(merged))
        })
        .catch((err: unknown) => console.error('merging unsaved text failed', err)),
    revert(version) {
      // The typing waiting goes first, as an ordinary save.
      void autosaver.flush()
      return autosaver.queue(async () => {
        if (gone) return 'deleted'
        if (autosaver.pending) throw new Error('the unsaved typing couldn’t be sent first')
        let serverCopy: Note
        try {
          // For its Attachments, which the Version's tokens may refer to.
          serverCopy = await server.getNote()
        } catch (err) {
          if (!(err instanceof HttpError && err.status === 404)) throw err
          deleted()
          return 'deleted'
        }
        // In the editor first, as if typed: a save refused as out of date then
        // merges the Version's text, not what it replaced.
        showInEditor(replacing(latest, version), serverCopy)
        try {
          await saved(() => saver.save(version, { revert: true }))
        } catch (err) {
          // It's in the editor, so it's saved with the next try, as typing is,
          // and the saver still says it's a Revert.
          console.error('saving a Revert failed: trying again later', err)
          change(latest)
          return 'unsaved'
        }
        return gone ? 'deleted' : 'saved'
      })
    },
    hide() {
      if (autosaver.pending) void autosaver.flush({ keepalive: true })
    },
    async end() {
      ended = true
      // The last save, and anything queued before it, such as a merge.
      const last = autosaver.flush({ keepalive: true })
      autosaver.dispose()
      try {
        await last
      } finally {
        // Kept text still stored (the server is down) is for another editor to merge now.
        unsaved.release()
      }
    },
  }

  if (typed && !sameText(typed, latest)) {
    latest = typed
    change(typed)
  }
  void session.mergeStored()
  return session
}
