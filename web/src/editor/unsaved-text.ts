// Unsaved text kept in the browser (ADR 0005). While a save waits, the editor
// keeps a copy of its Title and body in local storage, with the text and
// revision they started from, and clears it once a save goes through. A tab
// that closes before then (a save refused as it closed, or the server down)
// leaves its copy behind, and the next tab to open the Note merges it in by
// line and saves it.
//
// Each editor in each tab has a copy of its own, so two tabs on one Device
// never overwrite each other's.
import type { NoteText } from '@fridge-notes/shared'
import { HttpError, type Note, type SaveOutcome } from '../api/notes'
import { mergeNote } from '../note-text/merge'
import type { ServerCopy, SettleClashes } from './note-saver'

export const UNSAVED_TEXT_STORAGE_PREFIX = 'fridge-notes.unsaved-text.'

export type UnsavedTextStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>

/** One editor's copy of its unsaved text for one Note. */
export interface UnsavedText {
  /** Keeps `mine`, the editor's text, with `base`, the server's copy it started from, in place of any copy before. */
  keep(base: ServerCopy, mine: NoteText): void
  /** Throws the copy away: a save went through. */
  clear(): void
  /** Where it's stored. */
  readonly key: string
}

interface Stored {
  base: ServerCopy
  mine: NoteText
  /** When it was kept, ms since the epoch: copies are merged oldest first. */
  keptAt: number
}

// This page's own part of each key: tabs on a Device share local storage.
const thisTab = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
let editors = 0

const notePrefix = (noteId: number) => `${UNSAVED_TEXT_STORAGE_PREFIX}${noteId}.`
const defaultStorage = (): UnsavedTextStorage => localStorage

/** Runs `use` on storage, or does nothing when the browser has turned it off (some private modes). */
function attempt<T>(use: () => T, otherwise: T): T {
  try {
    return use()
  } catch {
    return otherwise
  }
}

/** A new editor's copy of its unsaved text for the Note `noteId`. */
export function unsavedText(noteId: number, storage: UnsavedTextStorage = defaultStorage()): UnsavedText {
  const key = `${notePrefix(noteId)}${thisTab}.${++editors}`
  return {
    key,
    keep(base, mine) {
      const stored: Stored = { base, mine: { title: mine.title, body: mine.body }, keptAt: Date.now() }
      attempt(() => storage.setItem(key, JSON.stringify(stored)), undefined)
    },
    clear() {
      attempt(() => storage.removeItem(key), undefined)
    },
  }
}

const isText = (t: unknown): t is NoteText =>
  typeof t === 'object' && t !== null && 'body' in t && typeof t.body === 'string' &&
  'title' in t && (t.title === null || typeof t.title === 'string')

function parse(json: string | null): Stored | null {
  try {
    const s = JSON.parse(json ?? '') as Partial<Stored>
    if (!isText(s.mine) || !s.base || !isText(s.base.text) || !Number.isInteger(s.base.revision)) return null
    return { base: s.base, mine: s.mine, keptAt: Number(s.keptAt) || 0 }
  } catch {
    return null
  }
}

/** Every copy stored for the Note, oldest first. One that can't be read is thrown away. */
function storedFor(noteId: number, storage: UnsavedTextStorage): Array<{ key: string; stored: Stored }> {
  return attempt(() => {
    const prefix = notePrefix(noteId)
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    const copies: Array<{ key: string; stored: Stored }> = []
    for (const key of keys) {
      const stored = parse(storage.getItem(key))
      if (stored) copies.push({ key, stored })
      else storage.removeItem(key)
    }
    return copies.sort((a, b) => a.stored.keptAt - b.stored.keptAt)
  }, [])
}

/** Throws away every copy stored for the Note (it's been deleted). True if there were any. */
export function discardStoredTexts(noteId: number, storage: UnsavedTextStorage = defaultStorage()): boolean {
  const copies = storedFor(noteId, storage)
  for (const { key } of copies) attempt(() => storage.removeItem(key), undefined)
  return copies.length > 0
}

export interface MergeStoredOptions {
  storage?: UnsavedTextStorage
  /** Fetches the server's copy of the Note (api/notes.ts getNote). */
  getNote(): Promise<Note>
  /** Sends one save, started from `baseRevision` (api/notes.ts saveNote). */
  send(text: NoteText, baseRevision: number): Promise<SaveOutcome>
  /** Settles each merge's Clashes, as the live editor's merges are. Every Clash is Keep both by default. */
  settle?: SettleClashes
  /** An editor's own copy, left alone: that editor still holds the text and saves it itself. */
  except?: UnsavedText
}

const textOf = ({ title, body }: NoteText): NoteText => ({ title, body })
const sameText = (a: NoteText, b: NoteText) => a.title === b.title && a.body === b.body
const keepBoth: SettleClashes = () => 'both'

/**
 * Merges every copy stored for the Note `noteId` into the server's copy, one
 * after another, by line, saving each and then throwing it away. Resolves
 * with the Note as saved, or undefined when nothing was stored. If the Note
 * has been deleted, every copy for it is thrown away and it's 'deleted'.
 * A copy that can't be saved (the server is down) stays for next time.
 */
export async function mergeStoredTexts(
  noteId: number,
  { storage = defaultStorage(), getNote, send, settle = keepBoth, except }: MergeStoredOptions,
): Promise<Note | 'deleted' | undefined> {
  const copies = storedFor(noteId, storage).filter(({ key }) => key !== except?.key)
  if (copies.length === 0) return undefined
  try {
    let server = await getNote()
    for (const { key, stored } of copies) {
      // Until a save of the merge sticks: a refusal brings a newer copy to merge with.
      for (;;) {
        const merge = mergeNote(stored.base.text, stored.mine, textOf(server))
        const merged = merge.settle(await settle(merge))
        if (sameText(merged, server)) break
        const outcome = await send(merged, server.revision)
        if ('saved' in outcome) {
          server = outcome.saved
          break
        }
        server = outcome.stale
      }
      attempt(() => storage.removeItem(key), undefined)
    }
    return server
  } catch (err) {
    if (!(err instanceof HttpError && err.status === 404)) throw err
    discardStoredTexts(noteId, storage)
    return 'deleted'
  }
}
