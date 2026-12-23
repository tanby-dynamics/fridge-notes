// The client side of the HTTP API. Shapes mirror server/src/notes/store.ts.
import type { NoteText } from '@fridge-notes/shared'
import type { Attachment } from './attachments'

export interface Note extends NoteText {
  id: number
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  revision: number
  /** Its complete Attachments; an upload in progress isn't one yet. */
  attachments: Attachment[]
  /** The URLs of the body's Links, in text order with duplicates removed. */
  links: string[]
}

/** A response that wasn't 2xx. */
export class HttpError extends Error {
  override name = 'HttpError'
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new HttpError(res.status, `${res.status} ${res.statusText} from ${res.url}`)
  return res.json() as Promise<T>
}

export const getCurrentNote = (): Promise<Note> => fetch('/api/current').then((r) => json<Note>(r))

export const getNote = (id: number): Promise<Note> => fetch(`/api/notes/${id}`).then((r) => json<Note>(r))

/** Browsers refuse a keepalive request whose body is over 64 KiB, so a bigger one is sent without it. */
const KEEPALIVE_MAX_BYTES = 60 * 1024

/** Saves a Note. keepalive lets the request finish after the page has gone (the last-chance save). */
export function saveNote(id: number, text: NoteText, options: { keepalive?: boolean } = {}): Promise<Note> {
  const body = JSON.stringify({ title: text.title, body: text.body })
  return fetch(`/api/notes/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: options.keepalive === true && new Blob([body]).size <= KEEPALIVE_MAX_BYTES,
  }).then((r) => json<Note>(r))
}

/** One row of the notes list. Mirrors NoteSummary in server/src/notes/store.ts. */
export interface NoteSummary {
  id: number
  title: string | null
  /** One line of the body's text; empty when there's none. */
  preview: string
  /** ISO 8601, UTC. */
  createdAt: string
}

/** Every Note, newest created first. */
export const listNotes = (): Promise<NoteSummary[]> => fetch('/api/notes').then((r) => json<NoteSummary[]>(r))

/** A run of a snippet's text; `match` when it's a word that matched. Mirrors server/src/search/index.ts. */
export interface SnippetPart {
  text: string
  match?: true
}

/** A row of the notes list that matched a search. */
export interface SearchResult extends NoteSummary {
  /** Why it matched: a line of the body or Title, or the matching filename. */
  snippet: SnippetPart[]
}

/** The Notes matching `q` (every word must start a word), newest created first. */
export const searchNotes = (q: string): Promise<SearchResult[]> =>
  fetch(`/api/notes?${new URLSearchParams({ q })}`).then((r) => json<SearchResult[]>(r))

/** Creates an empty Note, which the server makes the Current note. */
export const createNote = (): Promise<Note> => fetch('/api/notes', { method: 'POST' }).then((r) => json<Note>(r))

/**
 * Deletes a Note and its Attachments for everyone. Returns the Current note
 * afterwards: the same one, the newest created remaining Note, or a new empty one.
 */
export const deleteNote = (id: number): Promise<Note> =>
  fetch(`/api/notes/${id}`, { method: 'DELETE' }).then((r) => json<Note>(r))

/** Makes a Note the Current note for everyone, and returns it. */
export const setCurrentNote = (id: number): Promise<Note> =>
  fetch('/api/current', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  }).then((r) => json<Note>(r))
