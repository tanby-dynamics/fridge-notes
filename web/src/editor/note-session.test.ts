import type { NoteText } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import { HttpError, type Note, type NoteServer, type SaveOutcome, type SendOptions } from '../api/notes'
import type { NoteMerge } from '../note-text/merge'
import { createNoteSession, type NoteSession, type NoteSessionOptions } from './note-session'
import type { CopyLocks, UnsavedTextStorage } from './unsaved-text'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

/** A browser's local storage, shared by every tab on the Device. */
function deviceStorage(): UnsavedTextStorage & { readonly values: unknown[] } {
  const items = new Map<string, string>()
  return {
    get length() {
      return items.size
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    get values() {
      return [...items.values()].map((v) => JSON.parse(v) as unknown)
    },
  }
}

/**
 * The server's side of saving, as server/src/http/notes.ts does it: a save
 * from the current revision goes through, one from an older revision is
 * refused with the Note as it is now, and a save named by a saveId it has
 * been through already is answered with the Note as it is. `down` makes
 * every save fail as a network error does.
 */
function fakeServer(text: NoteText) {
  let current: Note | null = {
    id: 7,
    ...text,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    revision: 3,
    archived: false,
    pinned: false,
    attachments: [],
    links: [],
  }
  const landed = new Set<string>()
  const sent: Array<{ text: NoteText; baseRevision: number; options: SendOptions | undefined }> = []
  const gone = () => new HttpError(404, '404 Not Found from /api/notes/7')
  const accept = (t: NoteText) => {
    if (!current) throw gone()
    current = { ...current, title: t.title, body: t.body, revision: current.revision + 1 }
    return current
  }
  const server = {
    down: false,
    get note(): Note {
      if (!current) throw gone()
      return current
    },
    get text(): NoteText {
      return { title: server.note.title, body: server.note.body }
    },
    sent,
    savedElsewhere: (t: NoteText) => accept(t),
    deletedElsewhere: () => void (current = null),
    async getNote(): Promise<Note> {
      return server.note
    },
    async send(t: NoteText, baseRevision: number, options?: SendOptions): Promise<SaveOutcome> {
      sent.push({ text: t, baseRevision, options })
      if (server.down) throw new TypeError('Failed to fetch')
      if (options?.saveId && landed.has(options.saveId)) return { saved: server.note }
      if (baseRevision !== server.note.revision) return { stale: server.note }
      const saved = accept(t)
      if (options?.saveId) landed.add(options.saveId)
      return { saved }
    },
  }
  return server
}

type FakeServer = ReturnType<typeof fakeServer>

/** The Device's locks on kept text (Web Locks): a tab that closes lets its own go. */
function deviceLocks() {
  const held = new Set<string>()
  return {
    tab(): CopyLocks & { close(): void } {
      const mine = new Set<string>()
      return {
        hold(key) {
          held.add(key)
          mine.add(key)
          return () => {
            held.delete(key)
            mine.delete(key)
          }
        },
        async claim(key, task) {
          if (held.has(key)) return false
          held.add(key)
          try {
            await task()
            return true
          } finally {
            held.delete(key)
          }
        },
        close() {
          for (const key of mine) held.delete(key)
        },
      }
    },
  }
}

/**
 * A session for the Note on `server`, with an editor: what the session shows
 * goes in, and comes back as the editor's change, as NoteEditor does it.
 */
function open(server: FakeServer, options: Partial<NoteSessionOptions> & { storage?: UnsavedTextStorage } = {}) {
  const storage = options.storage ?? deviceStorage()
  const shown: NoteText[] = []
  let session: NoteSession
  session = createNoteSession({
    loaded: server.note,
    server: server as NoteServer,
    storage,
    show: (merge) => {
      shown.push(merge.text)
      session.edited(merge.text)
    },
    delayMs: 60_000,
    ...options,
  })
  return { session, shown, storage }
}

/** Lets queued work (the first stored-text merge, a save under way) finish. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a Note session', () => {
  it('saves typing from the revision it loaded', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { session } = open(server)
    await settled()

    session.edited(note('Shopping', 'milk', 'eggs'))
    await session.flush()

    expect(server.note).toMatchObject({ ...note('Shopping', 'milk', 'eggs'), revision: 4 })
  })

  it('after the save of a merge fails, saves the merge again, not the text from before it', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { session } = open(server)
    await settled()
    server.savedElsewhere(note(null, 'milk', 'tea'))
    // The refused save goes through to the server; the merge's save doesn't.
    const send = server.send
    server.send = async (t, baseRevision, options) => {
      if (server.sent.length === 1) server.down = true
      return send(t, baseRevision, options)
    }

    session.edited(note(null, 'milk', 'eggs'))
    await session.flush()
    server.down = false
    await session.flush()

    expect(server.text).toEqual(note(null, 'milk', 'tea', 'eggs'))
  })

  it('after a save went through but its answer was lost, doesn’t merge with its own text: the typing since is saved once', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { session } = open(server)
    await settled()
    // The first save reaches the server; its answer never comes back.
    const send = server.send
    server.send = async (t, baseRevision, options) => {
      const outcome = await send(t, baseRevision, options)
      if (server.sent.length === 1) throw new TypeError('Failed to fetch')
      return outcome
    }

    session.edited(note(null, 'milk', 'eggs'))
    await session.flush()
    session.edited(note(null, 'milk', 'eggs', 'tea'))
    await session.flush()

    expect(server.text).toEqual(note(null, 'milk', 'eggs', 'tea'))
    expect(session.text).toEqual(note(null, 'milk', 'eggs', 'tea'))
  })

  it('keeps both versions of a Clash found by the save as it ends, with no dialog left to ask', async () => {
    const server = fakeServer(note(null, 'milk'))
    // The dialog has gone with the editor: asked now, it would never answer.
    const { session } = open(server, { settle: () => new Promise<never>(() => {}) })
    await settled()
    server.savedElsewhere(note(null, 'soy milk'))

    session.edited(note(null, 'oat milk'))
    await session.end()

    expect(server.text).toEqual(note(null, 'soy milk', 'oat milk'))
  })

  it('takes a save sent as the tab closed that went through as saved, so the next tab doesn’t merge its text in again', async () => {
    const server = fakeServer(note(null, 'milk'))
    const storage = deviceStorage()
    const locks = deviceLocks()
    const closing = locks.tab()
    const send = server.send
    // The save as the tab closes reaches the server, but no page is left to hear back.
    const { session } = open(server, {
      storage,
      locks: closing,
      server: { getNote: server.getNote, send: (t, r, o) => (void send(t, r, o), new Promise<never>(() => {})) },
    })
    await settled()
    session.edited(note(null, 'milk', 'eggs'))
    session.hide()
    await settled()
    closing.close()
    expect(server.text).toEqual(note(null, 'milk', 'eggs'))
    // Then someone else deletes eggs, before this Device opens the Note again.
    server.savedElsewhere(note(null, 'milk'))

    open(server, { storage, locks: locks.tab() })
    await settled()

    expect(server.text).toEqual(note(null, 'milk'))
    expect(storage.values).toEqual([])
  })
})

describe('a Revert', () => {
  it('sends the unsaved typing first, then saves the Version’s Title and text as a Revert, from the revision that moved to', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { session, shown } = open(server)
    await settled()
    session.edited(note('Shopping', 'milk', 'eggs'))

    await session.revert(note('Groceries', 'bread'))

    expect(server.sent.map(({ text, baseRevision, options }) => ({ text, baseRevision, revert: options?.revert }))).toEqual([
      { text: note('Shopping', 'milk', 'eggs'), baseRevision: 3, revert: undefined },
      { text: note('Groceries', 'bread'), baseRevision: 4, revert: true },
    ])
    expect(server.text).toEqual(note('Groceries', 'bread'))
    // The editor shows it.
    expect(shown.at(-1)).toEqual(note('Groceries', 'bread'))
    expect(session.text).toEqual(note('Groceries', 'bread'))
  })

  it('refused as out of date, is merged with the other save by line, and saved again as a Revert', async () => {
    const server = fakeServer(note('Shopping', 'milk', 'eggs', 'bread'))
    const { session } = open(server)
    await settled()
    server.savedElsewhere(note('Shopping', 'milk', 'eggs', 'bread', 'tea'))

    await session.revert(note('Shopping', 'oat milk', 'eggs', 'bread'))

    expect(server.text).toEqual(note('Shopping', 'oat milk', 'eggs', 'bread', 'tea'))
    expect(server.sent.at(-1)?.options?.revert).toBe(true)
    expect(session.text).toEqual(note('Shopping', 'oat milk', 'eggs', 'bread', 'tea'))
  })

  it('whose save fails stays in the editor, and is saved as a Revert with the next try, even one refused and merged', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { session } = open(server)
    await settled()
    server.down = true

    await expect(session.revert(note('Groceries', 'bread'))).resolves.toBe('unsaved')
    expect(session.text).toEqual(note('Groceries', 'bread'))
    expect(session.pending).toBe(true)
    // Meanwhile someone else saves, so the next try is refused and merged.
    server.down = false
    server.savedElsewhere(note('Shopping', 'milk', 'tea'))
    session.edited(note('Groceries', 'bread', 'jam'))
    await session.flush()

    // The save that went through is the Revert's, so the text it replaced is kept.
    expect(server.text.title).toBe('Groceries')
    expect(server.note.revision).toBe(5)
    expect(server.sent.at(-1)?.options?.revert).toBe(true)
    // Once one has gone through, the saves after it are ordinary ones again.
    session.edited(note('Groceries', 'bread', 'jam', 'tea'))
    await session.flush()
    expect(server.sent.at(-1)?.options?.revert).toBeUndefined()
  })

  it('whose answer was lost is sent again as a Revert, by its own saveId, before the typing since', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { session } = open(server)
    await settled()
    // The Revert's save never reaches the server.
    const send = server.send
    server.send = async (t, baseRevision, options) => {
      if (options?.revert && server.sent.length === 0) {
        server.sent.push({ text: t, baseRevision, options })
        throw new TypeError('Failed to fetch')
      }
      return send(t, baseRevision, options)
    }

    await session.revert(note('Groceries', 'bread'))
    session.edited(note('Groceries', 'bread', 'jam'))
    await session.flush()

    expect(server.sent.map(({ text, options }) => ({ text, revert: options?.revert }))).toEqual([
      { text: note('Groceries', 'bread'), revert: true },
      { text: note('Groceries', 'bread'), revert: true },
      { text: note('Groceries', 'bread', 'jam'), revert: undefined },
    ])
    expect(server.sent[1]?.options?.saveId).toBe(server.sent[0]?.options?.saveId)
  })

  it('doesn’t happen when the unsaved typing can’t be sent: the editor keeps it', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { session, shown } = open(server)
    await settled()
    session.edited(note('Shopping', 'milk', 'eggs'))
    server.down = true

    await expect(session.revert(note('Groceries', 'bread'))).rejects.toThrow()

    expect(shown).toEqual([])
    expect(session.text).toEqual(note('Shopping', 'milk', 'eggs'))
    expect(server.sent.every(({ options }) => !options?.revert)).toBe(true)
  })
})
