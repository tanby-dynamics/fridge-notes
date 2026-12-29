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
import { sameText, textOf, type NoteText } from '@fridge-notes/shared'
import type { Note, SaveOutcome, SendOptions } from '../api/notes'
import { mergeNote, type Choices, type NoteMerge } from '../note-text/merge'
import type { MergeToShow } from './show-merge'

/** The text and revision a save starts from: what this tab last got from the server. */
export interface SaveBase {
  text: NoteText
  revision: number
}

/** A Note as the base of the next save. */
export const baseOf = (note: Note): SaveBase => ({ text: textOf(note), revision: note.revision })

/** How a merge's Clashes are settled, such as by asking (ClashDialog.tsx). */
export type SettleClashes = (merge: NoteMerge) => Choices | Promise<Choices>

/** Every Clash kept both: what closing the Clash dialog does, and what's done with no way to ask. */
export const keepBoth: SettleClashes = () => 'both'

export interface NoteSaverOptions {
  /** What the first save starts from: the Note as it was loaded. */
  base: SaveBase
  /** Sends one save, started from `baseRevision` (api/notes.ts NoteServer). */
  send(text: NoteText, baseRevision: number, options: SendOptions): Promise<SaveOutcome>
  /** What the editor holds now: mine, in a merge. */
  current(): NoteText
  /**
   * Puts a merge in the editor in place of `merge.mine`, which it holds.
   * `serverCopy` is the Note merged with, for its Attachments.
   */
  show(merge: MergeToShow, serverCopy: Note): void
  /**
   * Settles a merge's Clashes. It runs after `current()` is read and before
   * `show`, so typing must wait while it does. Without one, every Clash is
   * Keep both.
   */
  settle?: SettleClashes
}

export interface NoteSaver {
  /** The text and revision this tab last got from the server, after the latest save or merge. */
  readonly base: SaveBase
  /** Saves `text`. A save refused as out of date is merged and saved again. Resolves with the Note as saved. */
  save(text: NoteText, options?: SendOptions): Promise<Note>
  /**
   * Merges `serverCopy`, a newer copy of the Note, into what the editor
   * holds, shows the result, and saves it unless the server's copy already
   * says it all. Resolves with the Note as saved. A copy no newer than the
   * base changes nothing.
   */
  catchUp(serverCopy: Note, options?: SendOptions): Promise<Note>
}

export function createNoteSaver({ base: loaded, send, current, show, settle = keepBoth }: NoteSaverOptions): NoteSaver {
  let base = loaded

  const saver: NoteSaver = {
    get base() {
      return base
    },
    async save(text, options = {}) {
      const outcome = await send(text, base.revision, options)
      if ('stale' in outcome) return saver.catchUp(outcome.stale, options)
      base = baseOf(outcome.saved)
      return outcome.saved
    },
    async catchUp(serverCopy, options = {}) {
      // Old news, such as a copy fetched before one of this tab's saves landed.
      if (serverCopy.revision <= base.revision) return serverCopy
      const mine = current()
      const merge = mergeNote(base.text, mine, textOf(serverCopy))
      const choices = await settle(merge)
      let shown: MergeToShow = { text: merge.settle(choices), mine, lineOfMine: (line) => merge.lineOfMine(choices, line) }
      // Typing waits while Clashes are settled, but an upload can still finish
      // and put its Attachment in. What changed meanwhile is merged in too,
      // from the text the merge took as mine; nothing else changed it, so
      // there's nothing to ask about.
      const now = current()
      if (!sameText(now, mine)) {
        const since = mergeNote(mine, now, shown.text)
        shown = { text: since.settle('both'), mine: now, lineOfMine: (line) => since.lineOfMine('both', line) }
      }
      show(shown, serverCopy)
      base = baseOf(serverCopy)
      return sameText(shown.text, base.text) ? serverCopy : saver.save(shown.text, options)
    },
  }
  return saver
}
