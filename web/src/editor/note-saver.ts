// Saving a Note without wiping out someone else's save (ADR 0005). The saver
// keeps the text and revision this tab last got from the server, its base.
// Every save says which revision it started from; when the server refuses one
// because the Note has moved on, the saver merges what the editor holds with
// the server's copy by line, shows the merge in the editor and saves that,
// again and again until a save goes through.
//
// catchUp is the one place that merges a server copy into the editor and
// saves the result. A refused save goes through it, and so can anything else
// that learns of a newer copy.
import type { NoteText } from '@fridge-notes/shared'
import type { Note, SaveOutcome } from '../api/notes'
import { mergeNote, type NoteMerge, type Settle } from '../note-text/merge'
import type { SaveOptions } from './autosave'

/** The text and revision this tab last got from the server. */
export interface ServerCopy {
  text: NoteText
  revision: number
}

/** How a merge's Clashes are settled: one choice for all, or one per Clash. */
export type SettleClashes = (merge: NoteMerge) => Settle | readonly Settle[] | Promise<Settle | readonly Settle[]>

export interface NoteSaverOptions {
  /** The Note as it was loaded. */
  loaded: Note
  /** Sends one save, started from `baseRevision` (api/notes.ts saveNote). */
  send(text: NoteText, baseRevision: number, options: SaveOptions): Promise<SaveOutcome>
  /** What the editor holds now: mine, in a merge. */
  current(): NoteText
  /**
   * Puts merged text in the editor. `lineOfMine` says where each of the
   * editor's lines is now (0 the Title), so the cursor can stay on its line.
   * `serverCopy` is the Note merged with, for its Attachments.
   */
  show(merged: NoteText, lineOfMine: (line: number) => number, serverCopy: Note): void
  /**
   * Settles a merge's Clashes, such as by asking (ClashDialog.tsx). It runs
   * after `current()` is read and before `show`, so typing must wait while it
   * does. Without one, every Clash is Keep both.
   */
  settle?: SettleClashes
}

export interface NoteSaver {
  /** The text and revision this tab last got from the server, after the latest save or merge. */
  readonly base: ServerCopy
  /** Saves `text`. A save refused as out of date is merged and saved again. Resolves with the Note as saved. */
  save(text: NoteText, options?: SaveOptions): Promise<Note>
  /**
   * Merges `serverCopy`, a newer copy of the Note, into what the editor
   * holds, shows the result, and saves it unless the server's copy already
   * says it all. Resolves with the Note as saved. A copy no newer than the
   * base changes nothing.
   */
  catchUp(serverCopy: Note, options?: SaveOptions): Promise<Note>
  /** How this saver settles a merge's Clashes, so other merges of the Note settle theirs the same way. */
  readonly settle: SettleClashes
}

const textOf = ({ title, body }: NoteText): NoteText => ({ title, body })
const copyOf = (note: Note): ServerCopy => ({ text: textOf(note), revision: note.revision })
const sameText = (a: NoteText, b: NoteText) => a.title === b.title && a.body === b.body
const keepBoth: SettleClashes = () => 'both'

export function createNoteSaver({ loaded, send, current, show, settle = keepBoth }: NoteSaverOptions): NoteSaver {
  let base = copyOf(loaded)

  const saver: NoteSaver = {
    get base() {
      return base
    },
    settle,
    async save(text, options = {}) {
      const outcome = await send(text, base.revision, options)
      if ('stale' in outcome) return saver.catchUp(outcome.stale, options)
      base = copyOf(outcome.saved)
      return outcome.saved
    },
    async catchUp(serverCopy, options = {}) {
      // Old news, such as a copy fetched before one of this tab's saves landed.
      if (serverCopy.revision <= base.revision) return serverCopy
      const merge = mergeNote(base.text, current(), textOf(serverCopy))
      const choices = await settle(merge)
      const merged = merge.settle(choices)
      show(merged, (line) => merge.lineOfMine(choices, line), serverCopy)
      base = copyOf(serverCopy)
      return sameText(merged, base.text) ? serverCopy : saver.save(merged, options)
    },
  }
  return saver
}
