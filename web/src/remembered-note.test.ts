import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError, type Note } from './api/notes'
import { CURRENT_NOTE_STORAGE_KEY, loadDeviceNote, rememberedNoteId, rememberNote } from './remembered-note'

/** A Storage holding what's in `items`. */
function storage(items: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  return {
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => void (items[key] = value),
  }
}

/** A Storage the browser has turned off (some private modes): every use throws. */
const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
  setItem: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  },
}

const note = (id: number) => ({ id, title: null, body: '' }) as Note

afterEach(() => vi.unstubAllGlobals())

describe('rememberedNoteId', () => {
  it('reads back the Note remembered with rememberNote', () => {
    vi.stubGlobal('localStorage', storage())
    rememberNote(42)
    expect(rememberedNoteId()).toBe(42)
  })

  it('is null when nothing is stored, or anything that is not a Note id', () => {
    for (const stored of [undefined, '', 'abc', '0', '-3', '1.5']) {
      vi.stubGlobal('localStorage', storage(stored === undefined ? {} : { [CURRENT_NOTE_STORAGE_KEY]: stored }))
      expect(rememberedNoteId()).toBeNull()
    }
  })

  it('is null, and remembering does nothing, when storage is blocked', () => {
    vi.stubGlobal('localStorage', blocked)
    expect(() => rememberNote(7)).not.toThrow()
    expect(rememberedNoteId()).toBeNull()
  })
})

describe('loadDeviceNote', () => {
  const api = {
    getNote: vi.fn<(id: number) => Promise<Note>>(),
    getLatestNote: vi.fn(async () => note(99)),
  }
  beforeEach(() => {
    api.getNote.mockReset()
    vi.stubGlobal('localStorage', storage())
  })

  it('is the remembered Note', async () => {
    rememberNote(5)
    api.getNote.mockImplementation(async (id) => note(id))

    expect((await loadDeviceNote(api)).id).toBe(5)
  })

  it('is the Latest edited note when this Device remembers none', async () => {
    expect((await loadDeviceNote(api)).id).toBe(99)
    expect(api.getNote).not.toHaveBeenCalled()
  })

  it.each([404, 400])('is the Latest edited note when the remembered Note is refused with %i', async (status) => {
    rememberNote(5)
    api.getNote.mockRejectedValue(new HttpError(status, `${status} from /api/notes/5`))

    expect((await loadDeviceNote(api)).id).toBe(99)
  })

  it('fails when loading the remembered Note fails some other way', async () => {
    rememberNote(5)
    api.getNote.mockRejectedValue(new HttpError(500, '500 from /api/notes/5'))

    await expect(loadDeviceNote(api)).rejects.toThrow('500')
  })
})
