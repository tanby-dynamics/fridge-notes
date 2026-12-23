// The client side of the HTTP API. Shapes mirror server/src/notes/store.ts.
import type { NoteText } from '../note-text/convert'

export interface Note extends NoteText {
  id: number
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  revision: number
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${res.url}`)
  return res.json() as Promise<T>
}

export const getCurrentNote = (): Promise<Note> => fetch('/api/current').then((r) => json<Note>(r))

export const getNote = (id: number): Promise<Note> => fetch(`/api/notes/${id}`).then((r) => json<Note>(r))

export function saveNote(id: number, text: NoteText, options: { keepalive?: boolean } = {}): Promise<Note> {
  return fetch(`/api/notes/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: text.title, body: text.body }),
    keepalive: options.keepalive,
  }).then((r) => json<Note>(r))
}
