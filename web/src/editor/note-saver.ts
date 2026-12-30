// Saving a Note without wiping out someone else's save (ADR 0005). The saver
// keeps the text and revision this tab last got from the server, its base.
// Every save says which revision it started from; when the server refuses one
// because the Note has moved on, the saver merges what the editor holds with
// the server's copy by line, shows the merge in the editor and saves that,
// again and again until a save goes through.
//
// Each save goes with a saveId. One whose answer was lost may still have gone
// through, so it's sent again, by the same saveId, before the next save from
// that base: sent as a new save, it would be refused, and the editor's text
// merged with itself.
//
// A Revert (ADR 0006) says so with its save, so the server keeps the text it
// replaces. Until a save saying so goes through, every save sent says so: one
// sent again, one merged after being refused, and the next try after one
// failed all carry the Version's text, and the text it replaced is still the
// server's.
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

/** A save as the saver sends it: always named by a saveId. */
export type NamedSendOptions = SendOptions & { saveId: string }

// This page's own part of each saveId, so no two pages' saves share one.
const thisPage = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
let saveIds = 0
const newSaveId = () => `${thisPage}.${++saveIds}`

export interface NoteSaverOptions {
  /** What the first save starts from: the Note as it was loaded. */
  base: SaveBase
  /**
   * Sends one save, started from `baseRevision` (api/notes.ts NoteServer),
   * named by `options.saveId`. A save whose answer never came (it threw)
   * may have gone through: it's sent again, with the same saveId, before
   * anything else is sent from that base.
   */
  send(text: NoteText, baseRevision: number, options: NamedSendOptions): Promise<SaveOutcome>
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
  /**
   * Saves `text`. A save refused as out of date is merged and saved again.
   * Resolves with the Note as saved. With `revert`, this save and every one
   * after it say they're a Revert, until one of them goes through.
   */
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
  // The last save sent whose answer never came, from the base revision it named.
  let unanswered: { text: NoteText; revision: number; saveId: string; revert: boolean } | undefined
  // A Revert whose save hasn't gone through yet.
  let reverting = false
  // A save's options, saying it's a Revert or not.
  const asRevert = ({ revert: _, ...options }: SendOptions, revert: boolean): SendOptions =>
    revert ? { ...options, revert } : options

  const saver: NoteSaver = {
    get base() {
      return base
    },
    async save(text, options = {}) {
      if (options.revert) reverting = true
      if (unanswered?.revision === base.revision) {
        // It may have gone through. Sent again, the server says which: saved
        // (now, or before), and the Note moved on from the base by exactly
        // that save; or refused, and it never went through. It goes as it
        // went the first time, a Revert or not.
        const again = unanswered
        const outcome = await send(again.text, again.revision, { ...asRevert(options, again.revert), saveId: again.saveId })
        unanswered = undefined
        if ('saved' in outcome && again.revert) reverting = false
        if ('stale' in outcome) return saver.catchUp(outcome.stale, options)
        const moved = outcome.saved.revision === again.revision + 1
        base = moved ? baseOf(outcome.saved) : { text: textOf(again.text), revision: again.revision + 1 }
        if (outcome.saved.revision > base.revision) return saver.catchUp(outcome.saved, options)
        if (sameText(text, base.text)) return outcome.saved
      }
      const saveId = newSaveId()
      const revert = reverting
      unanswered = { text, revision: base.revision, saveId, revert }
      const outcome = await send(text, base.revision, { ...asRevert(options, revert), saveId })
      unanswered = undefined
      if ('stale' in outcome) return saver.catchUp(outcome.stale, options)
      if (revert) reverting = false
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
