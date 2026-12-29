// The Note an editor is for, which may not exist yet: New note opens its editor
// at once, before the server has made the Note, so typing straight after the
// tap is kept and saved once it's there.
import type { Note } from './api/notes'

export interface PendingNote {
  /** The server's copy; null while the server is still making it. */
  readonly note: Note | null
  /**
   * Settles with its id: at once for a Note that exists, or once the server
   * has made it. Uploads and saves started before then wait for it, and fail
   * with it if making the Note failed.
   */
  readonly id: Promise<number>
  /** Settles with the server's copy as it was made (or loaded), like `id`: the base of a save sent before this view had it. */
  readonly made: Promise<Note>
  /** ISO 8601, UTC. Until the server has made it, when New note was pressed. */
  readonly createdAt: string
}

/** A Note the server already has. */
export const existingNote = (note: Note): PendingNote => ({
  note,
  id: Promise.resolve(note.id),
  made: Promise.resolve(note),
  createdAt: note.createdAt,
})

/** A Note the server is making: `made` settles with it. */
export function creatingNote(made: Promise<Note>): PendingNote {
  const id = made.then((note) => note.id)
  // Whoever waits on the id sees the failure; it isn't unhandled meanwhile.
  id.catch(() => {})
  return { note: null, id, made, createdAt: new Date().toISOString() }
}

/** The same Note, now the server has made it. Its id stays the promise that's already settled. */
export const madeNote = (pending: PendingNote, note: Note): PendingNote => ({
  ...pending,
  note,
  createdAt: note.createdAt,
})
