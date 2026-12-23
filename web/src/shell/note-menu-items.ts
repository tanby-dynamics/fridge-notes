// The ⋯ menu's items for the Current note. This is the one place to add them:
// append an item to the list below, and widen NoteMenuContext if it needs more.
import type { Note } from '../api/notes'

export interface NoteMenuItem {
  /** Unique within the menu. */
  key: string
  label: string
  onSelect: () => void
  /** Shown in red, for destructive actions such as Delete note. */
  danger?: boolean
}

/** What an item can use. App builds it. */
export interface NoteMenuContext {
  /** The Current note, as it was loaded. */
  note: Note
  /** Shows another Note as the Current note (for example after a delete). */
  showNote: (note: Note) => void
  /** Reloads the notes list. */
  refreshList: () => void
}

/**
 * The items, in the order shown. Planned, in this order:
 * 📎 Attachments and links, 📄 Export PDF, 🗑 Delete note (danger).
 */
export function noteMenuItems(_context: NoteMenuContext): NoteMenuItem[] {
  return []
}
