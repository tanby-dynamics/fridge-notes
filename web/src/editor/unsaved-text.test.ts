import type { NoteText } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import { HttpError, type Note, type SaveOutcome, type SendOptions } from '../api/notes'
import {
  discardTextsOfDeletedNotes,
  mergeStoredTexts,
  tabLocks,
  unsavedText,
  type CopyLocks,
  type UnsavedTextStorage,
} from './unsaved-text'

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
    pinned: false,
    attachments: [],
    links: [],
  }
  const sent: Array<{ text: NoteText; baseRevision: number }> = []
  const landed = new Set<string>()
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
    send: async (t: NoteText, baseRevision: number, options?: SendOptions): Promise<SaveOutcome> => {
      sent.push({ text: t, baseRevision })
      if (!current) throw gone()
      // Sent again: it went through the first time.
      if (options?.saveId && landed.has(options.saveId)) return { saved: current }
      if (baseRevision !== current.revision) return { stale: current }
      if (options?.saveId) landed.add(options.saveId)
      return { saved: accept(t) }
    },
  }
}

/**
 * The Device's locks on stored copies (Web Locks): each tab's editors hold
 * their own copies, and a tab that closes lets its copies go.
 */
function deviceLocks() {
  const held = new Set<string>()
  const tab = (): CopyLocks & { close(): void } => {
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
        mine.clear()
      },
    }
  }
  return { tab }
}

/** Another tab's editor on the Note, which keeps its copy and then closes, as `copy.keep` and `close`. */
function otherTab(storage: UnsavedTextStorage, locks: ReturnType<typeof deviceLocks>) {
  const tab = locks.tab()
  return { copy: unsavedText(7, { storage, locks: tab }), close: () => tab.close() }
}

/** The Device every test runs on. */
const locks = deviceLocks()

/** The copy an editor kept in a tab that has closed since. */
function closedTab(noteId: number, storage: UnsavedTextStorage) {
  const tab = locks.tab()
  const copy = unsavedText(noteId, { storage, locks: tab })
  tab.close()
  return copy
}

const baseOf = (n: Note) => ({ text: { title: n.title, body: n.body }, revision: n.revision })

describe('unsaved text kept in the browser', () => {
  it('from a tab that closed is merged with the server’s copy, saved, then thrown away', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note('Shopping', '- [ ] milk'))
    // A tab typed eggs, and closed before the save went through.
    closedTab(7, storage).keep(baseOf(server.note), note('Shopping', '- [ ] milk', '- [ ] eggs'))
    server.savedElsewhere(note('Shopping', '- [ ] milk', '- [ ] tea'))

    const merged = await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

    expect(server.text).toEqual(note('Shopping', '- [ ] milk', '- [ ] tea', '- [ ] eggs'))
    expect(merged).toEqual(server.note)
    expect(storage.keys).toEqual([])
  })

  it('from two tabs on one Device are both kept, and merged one after another', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note('Shopping', 'milk'))
    const loaded = baseOf(server.note)
    closedTab(7, storage).keep(loaded, note('Shopping', 'milk', 'eggs'))
    closedTab(7, storage).keep(loaded, note('Shopping', 'milk', 'tea'))
    expect(storage.keys).toHaveLength(2)

    await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

    // Both added to the end: neither is a Clash, and each save is from the revision the one before made.
    expect(server.text).toEqual(note('Shopping', 'milk', 'eggs', 'tea'))
    expect(server.sent.map((s) => s.baseRevision)).toEqual([3, 4])
    expect(storage.keys).toEqual([])
  })

  it('keeps only the latest text of each editor, and none once it’s cleared', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const copy = closedTab(7, storage)
    copy.keep(baseOf(server.note), note(null, 'milk', 'e'))
    copy.keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    expect(storage.keys).toHaveLength(1)

    copy.clear()

    expect(await mergeStoredTexts(7, { storage, locks: locks.tab(), server })).toBeUndefined()
    expect(server.sent).toEqual([])
  })

  it('leaves an editor’s own copy alone: it still holds the text and saves it itself', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const thisTab = locks.tab()
    const own = unsavedText(7, { storage, locks: thisTab })
    own.keep(baseOf(server.note), note(null, 'milk', 'eggs'))

    expect(await mergeStoredTexts(7, { storage, locks: thisTab, server })).toBeUndefined()
    expect(storage.keys).toEqual([own.key])
  })

  it('leaves the copy of an editor in another tab that’s still open alone, until that tab closes', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const other = otherTab(storage, locks)
    other.copy.keep(baseOf(server.note), note(null, 'milk', 'eggs'))

    expect(await mergeStoredTexts(7, { storage, locks: locks.tab(), server })).toBeUndefined()
    expect(server.sent).toEqual([])
    // Still typing there, then closed before saving.
    other.copy.keep(baseOf(server.note), note(null, 'milk', 'eggs', 'tea'))
    other.close()

    await mergeStoredTexts(7, { storage, locks: locks.tab(), server })
    expect(server.text).toEqual(note(null, 'milk', 'eggs', 'tea'))
    expect(storage.keys).toEqual([])
  })

  it('is merged once when two tabs open the Note at the same moment', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    closedTab(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))

    await Promise.all([
      mergeStoredTexts(7, { storage, locks: locks.tab(), server }),
      mergeStoredTexts(7, { storage, locks: locks.tab(), server }),
    ])

    expect(server.text).toEqual(note(null, 'milk', 'eggs'))
    expect(server.sent).toHaveLength(1)
  })

  it('is only merged into its own Note', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    closedTab(8, storage).keep(baseOf(server.note), note(null, 'tea'))

    expect(await mergeStoredTexts(7, { storage, locks: locks.tab(), server })).toBeUndefined()
    expect(storage.keys).toHaveLength(1)
  })

  it('merges again with the newer copy when a save of the merge is refused', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    closedTab(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    // Someone saves between fetching the Note and sending the merge.
    const getNote = async () => {
      const fetched = await server.getNote()
      server.savedElsewhere(note(null, 'bread', 'milk'))
      return fetched
    }

    await mergeStoredTexts(7, { storage, locks: locks.tab(), server: { getNote, send: server.send } })

    expect(server.text).toEqual(note(null, 'bread', 'milk', 'eggs'))
    expect(storage.keys).toEqual([])
  })

  it('sends nothing when the server’s copy already says it all', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    const loaded = baseOf(server.note)
    // The keepalive save as the tab closed went through; only clearing the copy didn't happen.
    server.savedElsewhere(note(null, 'milk', 'eggs'))
    closedTab(7, storage).keep(loaded, note(null, 'milk', 'eggs'))

    expect(await mergeStoredTexts(7, { storage, locks: locks.tab(), server })).toEqual(server.note)
    expect(server.sent).toEqual([])
    expect(storage.keys).toEqual([])
  })

  describe('with the save its tab sent as it closed', () => {
    /** A tab that kept `typed`, sent its save as `saveId`, and closed before it heard back. */
    const sentAndClosed = (storage: UnsavedTextStorage, server: ReturnType<typeof fakeServer>, typed: NoteText) => {
      const tab = locks.tab()
      const copy = unsavedText(7, { storage, locks: tab })
      const base = baseOf(server.note)
      copy.keep(base, typed, { saveId: 'tab-a.1', text: typed })
      const sending = server.send(typed, base.revision, { saveId: 'tab-a.1' })
      tab.close()
      return { copy, base, sending }
    }

    it('is thrown away once that save is found to have gone through, so lines deleted since stay deleted', async () => {
      const storage = deviceStorage()
      const server = fakeServer(note(null, 'milk'))
      await sentAndClosed(storage, server, note(null, 'milk', 'eggs')).sending
      // Then someone else deletes eggs.
      server.savedElsewhere(note(null, 'milk'))

      await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

      expect(server.text).toEqual(note(null, 'milk'))
      expect(storage.keys).toEqual([])
    })

    it('is merged in when that save was refused', async () => {
      const storage = deviceStorage()
      const server = fakeServer(note(null, 'milk'))
      server.savedElsewhere(note(null, 'milk', 'tea'))
      const tab = locks.tab()
      const copy = unsavedText(7, { storage, locks: tab })
      // From the revision before tea.
      copy.keep({ text: note(null, 'milk'), revision: 3 }, note(null, 'milk', 'eggs'), {
        saveId: 'tab-a.1',
        text: note(null, 'milk', 'eggs'),
      })
      expect(await server.send(note(null, 'milk', 'eggs'), 3, { saveId: 'tab-a.1' })).toHaveProperty('stale')
      tab.close()

      await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

      expect(server.text).toEqual(note(null, 'milk', 'tea', 'eggs'))
      expect(storage.keys).toEqual([])
    })

    it('merges what was typed after that save on top of it', async () => {
      const storage = deviceStorage()
      const server = fakeServer(note(null, 'milk'))
      const { copy, base, sending } = sentAndClosed(storage, server, note(null, 'milk', 'eggs'))
      await sending
      copy.keep(base, note(null, 'milk', 'eggs', 'tea'))
      server.savedElsewhere(note(null, 'milk'))

      await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

      expect(server.text).toEqual(note(null, 'milk', 'tea'))
    })

    it('saves it when it never reached the server', async () => {
      const storage = deviceStorage()
      const server = fakeServer(note(null, 'milk'))
      const tab = locks.tab()
      unsavedText(7, { storage, locks: tab }).keep(baseOf(server.note), note(null, 'milk', 'eggs'), {
        saveId: 'tab-a.1',
        text: note(null, 'milk', 'eggs'),
      })
      tab.close()

      await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

      expect(server.note).toMatchObject({ ...note(null, 'milk', 'eggs'), revision: 4 })
      expect(storage.keys).toEqual([])
    })
  })

  it('isn’t merged in twice when the save of its merge went through but the answer was lost', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    closedTab(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    server.savedElsewhere(note(null, 'milk', 'tea'))
    // The merge's save reaches the server; its answer never comes back.
    const lost = async (t: NoteText, baseRevision: number, options?: SendOptions): Promise<SaveOutcome> => {
      await server.send(t, baseRevision, options)
      throw new TypeError('Failed to fetch')
    }
    await expect(mergeStoredTexts(7, { storage, locks: locks.tab(), server: { getNote: server.getNote, send: lost } })).rejects.toThrow('fetch')
    expect(server.text).toEqual(note(null, 'milk', 'tea', 'eggs'))

    await mergeStoredTexts(7, { storage, locks: locks.tab(), server })

    expect(server.text).toEqual(note(null, 'milk', 'tea', 'eggs'))
    expect(storage.keys).toEqual([])
  })

  describe('with a Clash', () => {
    const clashing = () => {
      const storage = deviceStorage()
      const server = fakeServer(note(null, 'milk'))
      closedTab(7, storage).keep(baseOf(server.note), note(null, 'oat milk'))
      server.savedElsewhere(note(null, 'soy milk'))
      return { storage, server }
    }

    it('keeps both, theirs first, when there’s no way to ask', async () => {
      const { storage, server } = clashing()
      await mergeStoredTexts(7, { storage, locks: locks.tab(), server })
      expect(server.text).toEqual(note(null, 'soy milk', 'oat milk'))
    })

    it('settles it as `settle` says, as the live editor’s merges are', async () => {
      const { storage, server } = clashing()
      const asked: unknown[] = []
      await mergeStoredTexts(7, {
        storage,
        locks: locks.tab(),
        server,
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
    closedTab(7, storage).keep(baseOf(server.note), note(null, 'milk', 'tea'))
    closedTab(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    server.deletedElsewhere()

    expect(await mergeStoredTexts(7, { storage, locks: locks.tab(), server })).toBe('deleted')
    expect(storage.keys).toEqual([])
  })

  it('stays for next time when it can’t be saved', async () => {
    const storage = deviceStorage()
    const server = fakeServer(note(null, 'milk'))
    closedTab(7, storage).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
    const down = async (): Promise<SaveOutcome> => {
      throw new TypeError('Failed to fetch')
    }

    await expect(mergeStoredTexts(7, { storage, locks: locks.tab(), server: { getNote: server.getNote, send: down } })).rejects.toThrow('fetch')
    expect(storage.keys).toHaveLength(1)
  })

  it('for any Note deleted since, not only the one opened, is thrown away, and that’s said once', async () => {
    const storage = deviceStorage()
    const kept = fakeServer(note(null, 'milk'))
    closedTab(7, storage).keep(baseOf(kept.note), note(null, 'milk', 'eggs'))
    closedTab(8, storage).keep(baseOf(kept.note), note(null, 'tea'))
    closedTab(8, storage).keep(baseOf(kept.note), note(null, 'jam'))
    const getNote = async (id: number) => {
      if (id === 8) throw new HttpError(404, '404 Not Found from /api/notes/8')
      return kept.note
    }

    expect(await discardTextsOfDeletedNotes(getNote, { storage, locks: locks.tab() })).toBe(true)
    expect(storage.keys).toEqual([expect.stringContaining('.7.')])
    expect(await discardTextsOfDeletedNotes(getNote, { storage, locks: locks.tab() })).toBe(false)
  })

  describe('without Web Locks (a page served over plain HTTP)', () => {
    let channels = 0
    /**
     * A tab's locks with no Web Locks, only a BroadcastChannel shared by
     * every tab on the Device. A tab that closes closes its channel.
     */
    const deviceWithoutWebLocks = () => {
      const name = `fridge-notes-test-locks-${++channels}`
      const open: BroadcastChannel[] = []
      const tab = () => {
        const channel = new BroadcastChannel(name)
        open.push(channel)
        return { locks: tabLocks({ channel }), close: () => channel.close() }
      }
      return { tab, closeAll: () => open.forEach((c) => c.close()) }
    }

    it('leaves the copy of an editor in another tab that’s still open alone, until that tab closes', async () => {
      const device = deviceWithoutWebLocks()
      try {
        const storage = deviceStorage()
        const server = fakeServer(note(null, 'milk'))
        const other = device.tab()
        const copy = unsavedText(7, { storage, locks: other.locks })
        copy.keep(baseOf(server.note), note(null, 'milk', 'eggs'))

        expect(await mergeStoredTexts(7, { storage, locks: device.tab().locks, server })).toBeUndefined()
        expect(server.sent).toEqual([])

        other.close()
        await mergeStoredTexts(7, { storage, locks: device.tab().locks, server })
        expect(server.text).toEqual(note(null, 'milk', 'eggs'))
        expect(storage.keys).toEqual([])
      } finally {
        device.closeAll()
      }
    })

    it('is merged once when two tabs open the Note at the same moment', async () => {
      const device = deviceWithoutWebLocks()
      try {
        const storage = deviceStorage()
        const server = fakeServer(note(null, 'milk'))
        const closed = device.tab()
        unsavedText(7, { storage, locks: closed.locks }).keep(baseOf(server.note), note(null, 'milk', 'eggs'))
        closed.close()

        await Promise.all([
          mergeStoredTexts(7, { storage, locks: device.tab().locks, server }),
          mergeStoredTexts(7, { storage, locks: device.tab().locks, server }),
        ])

        expect(server.text).toEqual(note(null, 'milk', 'eggs'))
        expect(server.sent).toHaveLength(1)
      } finally {
        device.closeAll()
      }
    })

    it('lets a claim go ahead when no other tab is open', async () => {
      const device = deviceWithoutWebLocks()
      try {
        let ran = false
        expect(await device.tab().locks.claim('k', async () => void (ran = true))).toBe(true)
        expect(ran).toBe(true)
      } finally {
        device.closeAll()
      }
    })
  })

  it('is neither kept nor merged when storage is blocked, and nothing throws', async () => {
    const server = fakeServer(note(null, 'milk'))
    const copy = unsavedText(7, { storage: blocked, locks: locks.tab() })
    expect(() => copy.keep(baseOf(server.note), note(null, 'eggs'))).not.toThrow()
    expect(() => copy.clear()).not.toThrow()
    expect(await discardTextsOfDeletedNotes(async () => server.note, { storage: blocked, locks: locks.tab() })).toBe(false)
    expect(await mergeStoredTexts(7, { storage: blocked, locks: locks.tab(), server })).toBeUndefined()
  })
})
