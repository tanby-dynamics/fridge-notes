// This Device's Current note, remembered in local storage.
//
// The Current note is per Device on purpose: opening a Note on the kitchen
// tablet mustn't change what every phone opens to. That makes it the one thing
// deliberately not shared in this otherwise single-shared-space app. Tabs in
// the same browser are the same Device; whichever opened a Note last wins on
// the next load.
import * as notesApi from './api/notes'
import type { Note } from './api/notes'

export const CURRENT_NOTE_STORAGE_KEY = 'fridge-notes.current-note-id'

/** The id of the Note this Device last showed, or null when it remembers none. */
export function rememberedNoteId(): number | null {
  try {
    const id = Number(localStorage.getItem(CURRENT_NOTE_STORAGE_KEY))
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    // Storage can be off (some private modes); then the Device remembers nothing.
    return null
  }
}

/** Makes a Note this Device's Current note. */
export function rememberNote(id: number): void {
  try {
    localStorage.setItem(CURRENT_NOTE_STORAGE_KEY, String(id))
  } catch {
    // As above: nothing is remembered, and the next load shows the Latest edited note.
  }
}

/**
 * This Device's Current note: the Note it remembers, or the Latest edited note
 * when it remembers none or the server refuses that Note (a 4xx: it no longer
 * exists, or the stored id is no good). Silently: nothing is said.
 * `api` is the HTTP API; only tests replace it.
 */
export async function loadDeviceNote(
  api: Pick<typeof notesApi, 'getNote' | 'getLatestNote'> = notesApi,
): Promise<Note> {
  const id = rememberedNoteId()
  if (id !== null) {
    try {
      return await api.getNote(id)
    } catch (err) {
      const refused = err instanceof notesApi.HttpError && err.status >= 400 && err.status < 500
      if (!refused) throw err
    }
  }
  return api.getLatestNote()
}
