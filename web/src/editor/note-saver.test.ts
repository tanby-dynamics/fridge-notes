import type { NoteText } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import type { Note, SaveOutcome } from '../api/notes'
import { baseOf, createNoteSaver, type NoteSaverOptions } from './note-saver'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

/**
 * The server's side of saving, as server/src/http/notes.ts does it: a save
 * started from the current revision goes through and moves it on by one; one
 * from an older revision is refused with the Note as it is now.
 */
function fakeServer(text: NoteText) {
  let current: Note = {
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
  const accept = (t: NoteText) => {
    current = { ...current, title: t.title, body: t.body, revision: current.revision + 1 }
    return current
  }
  return {
    get note() {
      return current
    },
    sent,
    /** Someone on another Device saves. */
    savedElsewhere: (t: NoteText) => accept(t),
    send: async (t: NoteText, baseRevision: number): Promise<SaveOutcome> => {
      sent.push({ text: t, baseRevision })
      return baseRevision === current.revision ? { saved: accept(t) } : { stale: current }
    },
  }
}

/** A saver for a Note loaded from `server`, with an editor that holds `typed`. */
function setUp(server: ReturnType<typeof fakeServer>, options: Partial<NoteSaverOptions> = {}) {
  const shown: Array<{ text: NoteText; lineOfMine: (line: number) => number }> = []
  const editor = { text: { title: server.note.title, body: server.note.body } as NoteText }
  const saver = createNoteSaver({
    base: baseOf(server.note),
    send: server.send,
    current: () => editor.text,
    show: ({ text, lineOfMine }) => {
      shown.push({ text, lineOfMine })
      editor.text = text
    },
    ...options,
  })
  return { saver, shown, editor }
}

describe('a Note saver', () => {
  it('saves from the revision it loaded, then from the one each save comes back with', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { saver, editor } = setUp(server)

    editor.text = note('Shopping', 'milk', 'eggs')
    await saver.save(editor.text)
    editor.text = note('Shopping', 'milk', 'eggs', 'tea')
    await saver.save(editor.text)

    expect(server.sent.map((s) => s.baseRevision)).toEqual([3, 4])
    expect(saver.base).toEqual({ text: note('Shopping', 'milk', 'eggs', 'tea'), revision: 5 })
  })

  it('merges a refused save with the server’s copy, shows the merge and saves it from the new revision', async () => {
    // Two Devices add to the end of the same list.
    const server = fakeServer(note('Shopping', '- [ ] milk'))
    const { saver, shown, editor } = setUp(server)
    server.savedElsewhere(note('Shopping', '- [ ] milk', '- [ ] tea'))

    editor.text = note('Shopping', '- [ ] milk', '- [ ] eggs')
    const saved = await saver.save(editor.text)

    const both = note('Shopping', '- [ ] milk', '- [ ] tea', '- [ ] eggs')
    expect(shown.map((s) => s.text)).toEqual([both])
    expect(server.sent.at(-1)).toEqual({ text: both, baseRevision: 4 })
    expect(server.note).toMatchObject({ ...both, revision: 5 })
    expect(saved).toMatchObject({ ...both, revision: 5 })
    expect(saver.base).toEqual({ text: both, revision: 5 })
  })

  it('tells the editor where my lines went, so the cursor can stay on its line', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { saver, shown, editor } = setUp(server)
    server.savedElsewhere(note(null, 'tea', 'jam', 'milk'))

    editor.text = note(null, 'milk', 'eggs')
    await saver.save(editor.text)

    expect(shown[0]!.text).toEqual(note(null, 'tea', 'jam', 'milk', 'eggs'))
    expect([1, 2].map(shown[0]!.lineOfMine)).toEqual([3, 4])
  })

  it('merges what the editor holds now, typing since the refused save was sent included', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { saver, editor } = setUp(server)
    server.savedElsewhere(note(null, 'tea', 'milk'))

    const sending = saver.save(note(null, 'milk', 'eggs'))
    editor.text = note(null, 'milk', 'eggs', 'jam')
    await sending

    expect(server.note).toMatchObject(note(null, 'tea', 'milk', 'eggs', 'jam'))
  })

  it('keeps both versions of a Clash until there’s a way to ask', async () => {
    const server = fakeServer(note('Shopping', 'milk'))
    const { saver, editor } = setUp(server)
    server.savedElsewhere(note('Weekly shop', 'soy milk'))

    editor.text = note('Groceries', 'oat milk')
    await saver.save(editor.text)

    expect(server.note).toMatchObject(note('Weekly shop', 'Groceries', 'soy milk', 'oat milk'))
  })

  it('settles Clashes the way it’s told to', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { saver, editor } = setUp(server, { settle: (merge) => merge.clashes.map(() => 'mine' as const) })
    server.savedElsewhere(note(null, 'soy milk'))

    editor.text = note(null, 'oat milk')
    await saver.save(editor.text)

    expect(server.note).toMatchObject(note(null, 'oat milk'))
  })

  it('merges again when someone else saved while the merge was on its way', async () => {
    const server = fakeServer(note(null, 'milk'))
    const send = server.send
    let interrupt = true
    const { saver, editor } = setUp(server, {
      send: async (t, baseRevision) => {
        // The merged save is beaten to it once.
        if (server.sent.length === 1 && interrupt) {
          interrupt = false
          server.savedElsewhere({ title: null, body: `${server.note.body}\njam` })
        }
        return send(t, baseRevision)
      },
    })
    server.savedElsewhere(note(null, 'milk', 'tea'))

    editor.text = note(null, 'milk', 'eggs')
    await saver.save(editor.text)

    expect(server.note).toMatchObject(note(null, 'milk', 'tea', 'jam', 'eggs'))
    expect(saver.base.revision).toBe(server.note.revision)
  })

  it('sends nothing more when the server’s copy already holds everything typed', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { saver, editor } = setUp(server)
    server.savedElsewhere(note(null, 'milk', 'eggs'))

    editor.text = note(null, 'milk', 'eggs')
    const saved = await saver.save(editor.text)

    expect(server.sent).toHaveLength(1)
    expect(saved.revision).toBe(4)
    expect(saver.base).toEqual({ text: note(null, 'milk', 'eggs'), revision: 4 })
  })

  it('leaves the editor alone when handed a copy no newer than the one it has', async () => {
    const server = fakeServer(note(null, 'milk'))
    const { saver, shown, editor } = setUp(server)
    const old = server.note
    editor.text = note(null, 'milk', 'eggs')
    await saver.save(editor.text)

    await saver.catchUp(old)

    expect(shown).toEqual([])
    expect(server.sent).toHaveLength(1)
    expect(saver.base.revision).toBe(4)
  })

  it('merges against the text a Restore put there, like any other save made elsewhere', async () => {
    const server = fakeServer(note('Plan', 'mine before'))
    const { saver, editor } = setUp(server)
    // A Restore replaced the Note in place, moving its revision on.
    server.savedElsewhere(note('Plan', 'from the Backup'))

    editor.text = note('Plan', 'mine before', 'typed after')
    await saver.save(editor.text)

    expect(server.note).toMatchObject(note('Plan', 'from the Backup', 'typed after'))
  })

  it('takes in what changed in the editor while a Clash was being settled, such as an upload finishing', async () => {
    const server = fakeServer(note(null, 'milk', 'uploading'))
    const { saver, shown, editor } = setUp(server, {
      settle: async () => {
        // Typing waits, but the upload finishes and puts its Attachment's token in.
        editor.text = note(null, 'oat milk', '[[attachment:9]]')
        return 'mine' as const
      },
    })
    server.savedElsewhere(note(null, 'soy milk', 'uploading', 'tea'))

    editor.text = note(null, 'oat milk', 'uploading')
    await saver.save(editor.text)

    expect(server.note).toMatchObject(note(null, 'oat milk', '[[attachment:9]]', 'tea'))
    // The cursor's line is followed from what the editor holds now.
    expect([1, 2].map(shown[0]!.lineOfMine)).toEqual([1, 2])
  })
})
