import type { NoteText } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import { HttpError, type Note, type SaveOutcome } from '../api/notes'
import { discardStoredTexts, mergeStoredTexts, unsavedText, type UnsavedTextStorage } from './unsaved-text'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

/** A browser's local storage, shared by every tab on the Device. */
function deviceStorage(): UnsavedTextStorage & { readonly keys: string[] } {
  const items = new Map<string, string>()
  return {
    get length() {
      return items.size
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    get keys() {
      return [...items.keys()]
    },
  }
}

/** Local storage the browser has turned off (some private modes): every use throws. */
const blocked: UnsavedTextStorage = {
  get length(): number {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
  key: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
  getItem: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
  setItem: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
  removeItem: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
}

/** The server's side, as server/src/http/notes.ts does it: a save from an old revision is refused with the Note as it is. */
function fakeServer(text: NoteText) {
  let current: Note | null = {
    id: 7,
    ...text,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    revision: 3,
    archived: false,
    attachments: [],
    links: [],
  }
  const sent: Array<{ text: NoteText; baseRevision: number }> = []
  const gone = () => new HttpError(404, '404 Not Found from /api/notes/7')
  const accept = (t: NoteText) => {
    if (!current) throw gone()
    current = { ...current, title: t.title, body: t.body, revision: current.revision + 1 }
    return current
  }
  return {
    get note(): Note {
      if (!current) throw gone()
      return current
    },
    get text(): NoteText {
      if (!current) throw gone()
      return { title: current.title, body: current.body }
    },
    sent,
    savedElsewhere: (t: NoteText) => accept(t),
    deletedElsewhere: () => void (current = null),
    getNote: async (): Promise<Note> => {
      if (!current) throw gone()
      return current
    },
    send: async (t: NoteText, baseRevision: number): Promise<SaveOutcome> => {
      sent.push({ text: t, baseRevision })
      if (!current) throw gone()
      return baseRevision === current.revision ? { saved: accept(t) } : { stale: current }
    },
  }
}

const baseOf = (n: Note) => ({ text: { title: n.title, body: n.body }, revision: n.revision })

describe('unsaved text kept in the browser', () => {
  it('from a tab that closed is merged with the server’s copy, saved, then thrown away', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note('Shopping', '- [ ] milk'))
    // A tab typed eggs, and closed before the save went through.
    unsavedText(7, storage).keep(baseOf(server.note), note('Shopping', '- [ ] milk', '- [ ] eggs'))
    server.savedElsewhere(note('Shopping', '- [ ] milk', '- [ ] tea'))

    const merged = await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send })

    expect(server.text).toEqual(note('Shopping', '- [ ] milk', '- [ ] tea', '- [ ] eggs'))
    expect(merged).toEqual(server.note)
    expect(storage.keys).toEqual([])
  })

  it('from two tabs on one Device are both kept, and merged one after another', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note('Shopping', 'milk'))
    const loaded = baseOf(server.note)
    unsavedText(7, storage).keep(loaded, note('Shopping', 'milk', 'eggs'))
    unsavedText(7, storage).keep(loaded, note('Shopping', 'milk', 'tea'))
    expect(storage.keys).toHaveLength(2)

    await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send })

    // Both added to the end: neither is a Clash, and each save is from the revision the one before made.
    expect(server.text).toEqual(note('Shopping', 'milk', 'eggs', 'tea'))
    expect(server.sent.map((s) => s.baseRevision)).toEqual([3, 4])
    expect(storage.keys).toEqual([])
  })

  it('keeps only the latest text of each editor, and none once it’s cleared', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const copy = unsavedText(7, storage)
    copy.keep(baseOf(server.note), note(null, 'milk', 'e'))
    copy.keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    expect(storage.keys).toHaveLength(1)

    copy.clear()

    expect(await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send })).toBeUndefined()
    expect(server.sent).toEqual([])
  })

  it('leaves an editor’s own copy alone: it still holds the text and saves it itself', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const own = unsavedText(7, storage)
    own.keep(baseOf(server.note), note(null, 'milk', 'eggs'))

    expect(await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send, except: own })).toBeUndefined()
    expect(storage.keys).toEqual([own.key])
  })

  it('is only merged into its own Note', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    unsavedText(8, storage).keep(baseOf(server.note), note(null, 'tea'))

    expect(await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send })).toBeUndefined()
    expect(storage.keys).toHaveLength(1)
  })

  it('merges again with the newer copy when a save of the merge is refused', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    unsavedText(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    // Someone saves between fetching the Note and sending the merge.
    const getNote = async () => {
      const fetched = await server.getNote()
      server.savedElsewhere(note(null, 'bread', 'milk'))
      return fetched
    }

    await mergeStoredTexts(7, { storage, getNote, send: server.send })

    expect(server.text).toEqual(note(null, 'bread', 'milk', 'eggs'))
    expect(storage.keys).toEqual([])
  })

  it('sends nothing when the server’s copy already says it all', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const loaded = baseOf(server.note)
    // The keepalive save as the tab closed went through; only clearing the copy didn't happen.
    server.savedElsewhere(note(null, 'milk', 'eggs'))
    unsavedText(7, storage).keep(loaded, note(null, 'milk', 'eggs'))

    expect(await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send })).toEqual(server.note)
    expect(server.sent).toEqual([])
    expect(storage.keys).toEqual([])
  })

  describe('with a Clash', () => {
    const clashing = () => {
      const storage = deviceStorage()
      const server = fakeServer(note(null, 'milk'))
      unsavedText(7, storage).keep(baseOf(server.note), note(null, 'oat milk'))
      server.savedElsewhere(note(null, 'soy milk'))
      return { storage, server }
    }

    it('keeps both, theirs first, when there’s no way to ask', async () => {
      const { storage, server } = clashing()
      await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send })
      expect(server.text).toEqual(note(null, 'soy milk', 'oat milk'))
    })

    it('settles it as `settle` says, as the live editor’s merges are', async () => {
      const { storage, server } = clashing()
      const asked: unknown[] = []
      await mergeStoredTexts(7, {
        storage,
        getNote: server.getNote,
        send: server.send,
        settle: async (merge) => {
          asked.push(merge.clashes)
          return 'mine' as const
        },
      })
      expect(asked).toEqual([[{ part: 'body', mine: ['oat milk'], theirs: ['soy milk'] }]])
      expect(server.text).toEqual(note(null, 'oat milk'))
    })
  })

  it('for a Note deleted since is thrown away, every copy of it, and the Note is reported deleted', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const own = unsavedText(7, storage)
    own.keep(baseOf(server.note), note(null, 'milk', 'tea'))
    unsavedText(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    server.deletedElsewhere()

    expect(await mergeStoredTexts(7, { storage, getNote: server.getNote, send: server.send, except: own })).toBe(
      'deleted',
    )
    expect(storage.keys).toEqual([])
  })

  it('stays for next time when it can’t be saved', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    unsavedText(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    const down = async (): Promise<SaveOutcome> => {
      throw new TypeError('Failed to fetch')
    }

    await expect(mergeStoredTexts(7, { storage, getNote: server.getNote, send: down })).rejects.toThrow('fetch')
    expect(storage.keys).toHaveLength(1)
  })

  it('can be thrown away for a Note found deleted some other way', () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    unsavedText(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))

    expect(discardStoredTexts(7, storage)).toBe(true)
    expect(discardStoredTexts(7, storage)).toBe(false)
    expect(storage.keys).toEqual([])
  })

  it('is neither kept nor merged when storage is blocked, and nothing throws', async () => {
    const server = fakeServer(note(null, 'milk'))
    const copy = unsavedText(7, blocked)
    expect(() => copy.keep(baseOf(server.note), note(null, 'eggs'))).not.toThrow()
    expect(() => copy.clear()).not.toThrow()
    expect(discardStoredTexts(7, blocked)).toBe(false)
    expect(await mergeStoredTexts(7, { storage: blocked, getNote: server.getNote, send: server.send })).toBeUndefined()
  })
})
