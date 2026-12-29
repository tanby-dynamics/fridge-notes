// Unsaved text kept in the browser (ADR 0005). While a save waits, the editor
// keeps a copy of its Title and body in local storage, with the text and
// revision they started from, and clears it once a save goes through. A tab
// that closes before then (a save refused as it closed, or the server down)
// leaves its copy behind, and the next tab to open the Note merges it in by
// line and saves it.
//
// Each editor in each tab has a copy of its own, so two tabs on one Device
// never overwrite each other's. An editor holds a lock on its copy (Web
// Locks, or asking the other tabs where a page served over plain HTTP has
// none) while it's open, so only a copy nobody holds any more is merged,
// and a merge holds it too, so two tabs opening the Note never both merge it.
// A tab that closes lets its locks go.
//
// A save sent as the tab closes may go through with nobody left to clear the
// copy. So the copy records each save sent from it, by a saveId, and whoever
// merges the copy sends that save again first: the server answers one it has
// been through already with the Note as it is now (api/notes.ts saveNote),
// and the copy's text is merged from what that save sent, not from before it.
import { sameText, textOf, type NoteText } from '@fridge-notes/shared'
import { HttpError, type Note, type NoteServer } from '../api/notes'
import { createNoteSaver, keepBoth, type SaveBase, type SettleClashes } from './note-saver'

export const UNSAVED_TEXT_STORAGE_PREFIX = 'fridge-notes.unsaved-text.'

export type UnsavedTextStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>

/** A save sent from a copy's base: what it sent, and the saveId it went as. */
export interface SentSave {
  saveId: string
  text: NoteText
}

/** One editor's copy of its unsaved text for one Note. */
export interface UnsavedText {
  /**
   * Keeps `mine`, the editor's text, with `base`, the server's copy it
   * started from, in place of any copy before. `sent` is a save of `base`'s
   * revision on its way; one sent before stays recorded until the base moves on.
   */
  keep(base: SaveBase, mine: NoteText, sent?: SentSave): void
  /** Throws the copy away: a save went through. */
  clear(): void
  /** The editor has gone: a copy still stored is left for another editor to merge. */
  release(): void
  /** Where it's stored. */
  readonly key: string
}

/** Who holds which stored copy: an editor its own while it's open, and a merge the one it's merging. */
export interface CopyLocks {
  /** Holds `key` until the function it returns is called. */
  hold(key: string): () => void
  /** Runs `task` holding `key`, if nobody holds it now; resolves false, without running it, if someone does. */
  claim(key: string, task: () => Promise<void>): Promise<boolean>
}

/** How a tab finds out what the Device's other tabs hold (tabLocks). */
export interface TabLockMeans {
  /** Web Locks: only in a secure context (HTTPS, or localhost). */
  manager?: Pick<LockManager, 'request'>
  /** Without Web Locks, a channel to every other tab on the Device, which answer for what they hold. */
  channel?: Pick<BroadcastChannel, 'postMessage' | 'addEventListener'>
  /** How long a claim without Web Locks waits for other tabs to answer. */
  answerWithinMs?: number
}

/** The channel tabs ask on, when there are no Web Locks. */
export const UNSAVED_TEXT_LOCKS_CHANNEL = 'fridge-notes.unsaved-text-locks'

/** How long a claim without Web Locks waits for answers: far longer than a message between tabs takes. */
const ANSWER_WITHIN_MS = 250

// Without Web Locks: a tab about to claim a copy asks every other tab, and
// waits. One that holds it answers so. One claiming it too at the same moment
// answers with its own token, and the lower token goes ahead: each of the two
// hears the other's, so they agree. A tab that has closed answers nothing.
type LockMessage =
  | { ask: string; token: string }
  | { held: string; to: string }
  | { claiming: string; token: string; to: string }

const defaultMeans = (): TabLockMeans => {
  const manager = globalThis.navigator?.locks
  if (manager) return { manager }
  return typeof BroadcastChannel === 'function' ? { channel: new BroadcastChannel(UNSAVED_TEXT_LOCKS_CHANNEL) } : {}
}

/**
 * One tab's locks on stored copies, shared by every tab on the Device and let
 * go when a tab closes: Web Locks where there are any, and otherwise asking
 * the other tabs (pages served over plain HTTP have no Web Locks). With
 * neither, only this tab's own are known.
 */
export function tabLocks({ manager, channel, answerWithinMs = ANSWER_WITHIN_MS }: TabLockMeans = defaultMeans()): CopyLocks {
  const held = new Set<string>()
  // This tab's claims waiting for answers, by key: each one's token, and whether another tab has it.
  const claiming = new Map<string, { token: string; lost: boolean }>()

  channel?.addEventListener('message', (event: MessageEvent<LockMessage>) => {
    const m = event.data
    if ('ask' in m) {
      const mine = claiming.get(m.ask)
      if (held.has(m.ask)) channel.postMessage({ held: m.ask, to: m.token } satisfies LockMessage)
      else if (mine) {
        channel.postMessage({ claiming: m.ask, token: mine.token, to: m.token } satisfies LockMessage)
        if (m.token < mine.token) mine.lost = true
      }
    } else if ('held' in m) {
      const mine = claiming.get(m.held)
      if (mine?.token === m.to) mine.lost = true
    } else {
      const mine = claiming.get(m.claiming)
      if (mine?.token === m.to && m.token < mine.token) mine.lost = true
    }
  })

  /** Without Web Locks: true once no other tab holds `key` or is claiming it first. */
  const nobodyElseHolds = async (key: string): Promise<boolean> => {
    if (!channel) return true
    const mine = { token: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, lost: false }
    claiming.set(key, mine)
    try {
      channel.postMessage({ ask: key, token: mine.token } satisfies LockMessage)
      await new Promise((resolve) => setTimeout(resolve, answerWithinMs))
      return !mine.lost
    } finally {
      claiming.delete(key)
    }
  }

  return {
    hold(key) {
      held.add(key)
      let release = () => {}
      if (manager) {
        const until = new Promise<void>((resolve) => (release = resolve))
        manager.request(key, () => until).catch((err: unknown) => console.error('holding unsaved text failed', err))
      }
      return () => {
        held.delete(key)
        release()
      }
    },
    async claim(key, task) {
      if (held.has(key) || claiming.has(key)) return false
      if (!manager && !(await nobodyElseHolds(key))) return false
      held.add(key)
      try {
        if (!manager) {
          await task()
          return true
        }
        return await manager.request(key, { ifAvailable: true }, async (lock) => {
          if (!lock) return false
          await task()
          return true
        })
      } finally {
        held.delete(key)
      }
    },
  }
}

interface Stored {
  base: SaveBase
  mine: NoteText
  /** When it was kept, ms since the epoch: copies are merged oldest first. */
  keptAt: number
  /** The last save sent from `base`, which may have gone through. */
  sent?: SentSave
}

// This page's own part of each key: tabs on a Device share local storage.
const thisTab = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
let editors = 0
let thisTabsLocks: CopyLocks | undefined
const defaultLocks = () => (thisTabsLocks ??= tabLocks())

const notePrefix = (noteId: number) => `${UNSAVED_TEXT_STORAGE_PREFIX}${noteId}.`
const defaultStorage = (): UnsavedTextStorage => globalThis.localStorage

/** Runs `use` on storage, or does nothing when the browser has turned it off (some private modes). */
function attempt<T>(use: () => T, otherwise: T): T {
  try {
    return use()
  } catch {
    return otherwise
  }
}

export interface UnsavedTextOptions {
  /** Local storage by default. */
  storage?: UnsavedTextStorage
  /** This tab's (tabLocks) by default. */
  locks?: CopyLocks
}

/** A new editor's copy of its unsaved text for the Note `noteId`, held until it's released. */
export function unsavedText(
  noteId: number,
  { storage = defaultStorage(), locks = defaultLocks() }: UnsavedTextOptions = {},
): UnsavedText {
  const key = `${notePrefix(noteId)}${thisTab}.${++editors}`
  const release = locks.hold(key)
  let lastSent: (SentSave & { revision: number }) | undefined
  return {
    key,
    keep(base, mine, sent) {
      if (sent) lastSent = { ...sent, text: textOf(sent.text), revision: base.revision }
      // A save from an older base was refused, or went through and moved the base on.
      else if (lastSent?.revision !== base.revision) lastSent = undefined
      const stored: Stored = { base, mine: textOf(mine), keptAt: Date.now() }
      if (lastSent) stored.sent = { saveId: lastSent.saveId, text: lastSent.text }
      attempt(() => storage.setItem(key, JSON.stringify(stored)), undefined)
    },
    clear() {
      lastSent = undefined
      attempt(() => storage.removeItem(key), undefined)
    },
    release,
  }
}

const isText = (t: unknown): t is NoteText =>
  typeof t === 'object' && t !== null && 'body' in t && typeof t.body === 'string' &&
  'title' in t && (t.title === null || typeof t.title === 'string')

function parse(json: string | null): Stored | null {
  try {
    const s = JSON.parse(json ?? '') as Partial<Stored>
    if (!isText(s.mine) || !s.base || !isText(s.base.text) || !Number.isInteger(s.base.revision)) return null
    const stored: Stored = { base: s.base, mine: s.mine, keptAt: Number(s.keptAt) || 0 }
    if (s.sent && typeof s.sent.saveId === 'string' && isText(s.sent.text)) stored.sent = s.sent
    return stored
  } catch {
    return null
  }
}

/** The keys of the copies stored for the Note `noteId`, or for every Note. */
function storedKeys(storage: UnsavedTextStorage, noteId?: number): string[] {
  return attempt(() => {
    const prefix = noteId === undefined ? UNSAVED_TEXT_STORAGE_PREFIX : notePrefix(noteId)
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    return keys
  }, [])
}

/** The copy stored at `key`, if there is one. One that can't be read is thrown away. */
function read(storage: UnsavedTextStorage, key: string): Stored | null {
  return attempt(() => {
    const json = storage.getItem(key)
    if (json === null) return null
    const stored = parse(json)
    if (!stored) storage.removeItem(key)
    return stored
  }, null)
}

/** The keys of the Note's stored copies, oldest kept first. */
function oldestFirst(storage: UnsavedTextStorage, noteId: number): string[] {
  return storedKeys(storage, noteId)
    .map((key) => ({ key, keptAt: read(storage, key)?.keptAt }))
    .filter((c): c is { key: string; keptAt: number } => c.keptAt !== undefined)
    .sort((a, b) => a.keptAt - b.keptAt)
    .map((c) => c.key)
}

/** Throws away every copy stored for the Note that nobody holds. True if there were any. */
async function discard(noteId: number, storage: UnsavedTextStorage, locks: CopyLocks): Promise<boolean> {
  let found = false
  for (const key of storedKeys(storage, noteId)) {
    await locks.claim(key, async () => {
      found = true
      attempt(() => storage.removeItem(key), undefined)
    })
  }
  return found
}

const isGone = (err: unknown) => err instanceof HttpError && err.status === 404

/**
 * Throws away the copies stored for any Note deleted since, which nobody
 * will open to merge them: a Note other than the one on screen can be
 * deleted elsewhere while its copy waits. True if there were any, so the
 * Device can say what happened to the typing.
 */
export async function discardTextsOfDeletedNotes(
  getNote: (id: number) => Promise<Note>,
  options: UnsavedTextOptions = {},
): Promise<boolean> {
  const storage = options.storage ?? defaultStorage()
  const ids = new Set(
    storedKeys(storage)
      .map((key) => Number(key.slice(UNSAVED_TEXT_STORAGE_PREFIX.length).split('.')[0]))
      .filter(Number.isInteger),
  )
  let found = false
  for (const id of ids) {
    try {
      await getNote(id)
    } catch (err) {
      if (!isGone(err)) {
        console.error('checking unsaved text’s Note failed', err)
        continue
      }
      if (await discard(id, storage, options.locks ?? defaultLocks())) found = true
    }
  }
  return found
}

export interface MergeStoredOptions extends UnsavedTextOptions {
  /** The Note on the server. */
  server: NoteServer
  /** Settles each merge's Clashes, as the live editor's merges are. Every Clash is Keep both by default. */
  settle?: SettleClashes
}

/**
 * Merges one stored copy into the Note on the server, `server` its copy as
 * last seen (undefined before it's fetched), and saves the merge, as a live
 * editor holding the copy's text would. Resolves with the Note as saved.
 * Each save of the merge is recorded in the copy, by `keep`, before it's
 * sent, so one whose answer is lost isn't merged in again from the old base.
 */
async function mergeCopy(
  { base, mine, sent }: Stored,
  server: Note | undefined,
  note: NoteServer,
  settle: SettleClashes,
  keep: (copy: Omit<Stored, 'keptAt'>) => void,
): Promise<Note> {
  let from = base
  if (sent) {
    // Sent again: either it went through as its tab closed, and the server
    // says so, or it goes through now. Either way the Note moved on from
    // `base` by exactly that save. Refused, it never went through.
    const outcome = await note.send(sent.text, base.revision, { saveId: sent.saveId })
    if ('saved' in outcome) from = { text: sent.text, revision: base.revision + 1 }
    server = 'saved' in outcome ? outcome.saved : outcome.stale
  }
  server ??= await note.getNote()
  let text = mine
  const saver = createNoteSaver({
    base: from,
    send(t, baseRevision, options) {
      keep({ base: saver.base, mine: text, sent: { saveId: options.saveId, text: textOf(t) } })
      return note.send(t, baseRevision, options)
    },
    current: () => text,
    show: (merge) => void (text = merge.text),
    settle,
  })
  if (server.revision > from.revision) return saver.catchUp(server)
  return sameText(text, from.text) ? server : saver.save(text)
}

/**
 * Merges every copy stored for the Note `noteId` that nobody holds into the
 * server's copy, one after another, by line, saving each and then throwing
 * it away. Resolves with the Note as saved, or undefined when there was
 * nothing to merge. If the Note has been deleted, those copies are thrown
 * away and it's 'deleted'. A copy that can't be saved (the server is down)
 * stays for next time.
 */
export async function mergeStoredTexts(
  noteId: number,
  { storage = defaultStorage(), locks = defaultLocks(), server: note, settle = keepBoth }: MergeStoredOptions,
): Promise<Note | 'deleted' | undefined> {
  let server: Note | undefined
  let merged = false
  try {
    for (const key of oldestFirst(storage, noteId)) {
      await locks.claim(key, async () => {
        // Read again, now it's held: another tab may have merged it meanwhile.
        const stored = read(storage, key)
        if (!stored) return
        const keep = (copy: Omit<Stored, 'keptAt'>) =>
          attempt(() => storage.setItem(key, JSON.stringify({ ...copy, keptAt: stored.keptAt } satisfies Stored)), undefined)
        server = await mergeCopy(stored, server, note, settle, keep)
        merged = true
        attempt(() => storage.removeItem(key), undefined)
      })
    }
  } catch (err) {
    if (!isGone(err)) throw err
    await discard(noteId, storage, locks)
    return 'deleted'
  }
  return merged ? server : undefined
}
