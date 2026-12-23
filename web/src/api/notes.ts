// The client side of the HTTP API. Its list and search shapes are shared/src/api.ts.
import type { Attachment, NoteSummary, NoteText, SearchResult } from '@fridge-notes/shared'
import { connection } from './connection'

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

export const getCurrentNote = (): Promise<Note> => connection.fetch('/api/current').then((r) => json<Note>(r))

export const getNote = (id: number): Promise<Note> => connection.fetch(`/api/notes/${id}`).then((r) => json<Note>(r))

/** Browsers refuse a keepalive request whose body is over 64 KiB, so a bigger one is sent without it. */
const KEEPALIVE_MAX_BYTES = 60 * 1024

/** Saves a Note. keepalive lets the request finish after the page has gone (the last-chance save). */
export function saveNote(id: number, text: NoteText, options: { keepalive?: boolean } = {}): Promise<Note> {
  const body = JSON.stringify({ title: text.title, body: text.body })
  return connection.fetch(`/api/notes/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: options.keepalive === true && new Blob([body]).size <= KEEPALIVE_MAX_BYTES,
  }).then((r) => json<Note>(r))
}

/** Every Note, newest created first. */
export const listNotes = (): Promise<NoteSummary[]> => connection.fetch('/api/notes').then((r) => json<NoteSummary[]>(r))

/** The Notes matching `q` (every word must start a word), newest created first. */
export const searchNotes = (q: string): Promise<SearchResult[]> =>
  connection.fetch(`/api/notes?${new URLSearchParams({ q })}`).then((r) => json<SearchResult[]>(r))

/** Creates an empty Note, which the server makes the Current note. */
export const createNote = (): Promise<Note> => connection.fetch('/api/notes', { method: 'POST' }).then((r) => json<Note>(r))

/**
 * Deletes a Note and its Attachments for everyone. Returns the Current note
 * afterwards: the same one, the newest created remaining Note, or a new empty one.
 */
export const deleteNote = (id: number): Promise<Note> =>
  connection.fetch(`/api/notes/${id}`, { method: 'DELETE' }).then((r) => json<Note>(r))

/** Makes a Note the Current note for everyone, and returns it. */
export const setCurrentNote = (id: number): Promise<Note> =>
  connection.fetch('/api/current', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  }).then((r) => json<Note>(r))
