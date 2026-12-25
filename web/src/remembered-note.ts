// This Device's Current note, remembered in local storage.
//
// The Current note is per Device on purpose: opening a Note on the kitchen
// tablet mustn't change what every phone opens to. That makes it the one thing
// deliberately not shared in this otherwise single-shared-space app. Tabs in
// the same browser are the same Device; whichever opened a Note last wins on
// the next load.

const KEY = 'fridge-notes:current-note-id'

/** The id of the Note this Device last showed, or null when it remembers none. */
export function rememberedNoteId(): number | null {
  try {
    const id = Number(localStorage.getItem(KEY))
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    // Storage can be off (some private modes); then the Device remembers nothing.
    return null
  }
}

/** Makes a Note this Device's Current note. */
export function rememberNote(id: number): void {
  try {
    localStorage.setItem(KEY, String(id))
  } catch {
    // As above: nothing is remembered, and the next load shows the Latest edited note.
  }
}
