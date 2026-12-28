// The client side of the HTTP API. Its list and search shapes are shared/src/api.ts.
import type { Attachment, NoteSummary, NoteText, SearchResult } from '@fridge-notes/shared'
import { connection } from './connection'

export interface Note extends NoteText {
  id: number
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  revision: number
  /** Put away: left out of the notes list, search and the Latest edited note. */
  archived: boolean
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

/**
 * The Latest edited note: the Note most recently created or saved, by anyone.
 * The server makes an empty Note first if there are none.
 */
export const getLatestNote = (): Promise<Note> => connection.fetch('/api/notes/latest').then((r) => json<Note>(r))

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

export interface ListOptions {
  /** Take in the Archived notes too ("Show archived notes"). */
  includeArchived?: boolean
}

const listQuery = (params: Record<string, string>, { includeArchived = false }: ListOptions) =>
  new URLSearchParams(includeArchived ? { ...params, archived: 'include' } : params).toString()

/** Every Note but the Archived ones (unless `includeArchived`), newest created first. */
export const listNotes = (options: ListOptions = {}): Promise<NoteSummary[]> => {
  const query = listQuery({}, options)
  return connection.fetch(query ? `/api/notes?${query}` : '/api/notes').then((r) => json<NoteSummary[]>(r))
}

/** The Notes matching `q` (every word must start a word), newest created first. Archived notes only with `includeArchived`. */
export const searchNotes = (q: string, options: ListOptions = {}): Promise<SearchResult[]> =>
  connection.fetch(`/api/notes?${listQuery({ q }, options)}`).then((r) => json<SearchResult[]>(r))

/** Creates an empty Note. */
export const createNote = (): Promise<Note> => connection.fetch('/api/notes', { method: 'POST' }).then((r) => json<Note>(r))

/**
 * Deletes a Note and its Attachments for everyone. Returns the Note to show next:
 * the Latest edited note among those that remain, or a new empty one.
 */
export const deleteNote = (id: number): Promise<Note> =>
  connection.fetch(`/api/notes/${id}`, { method: 'DELETE' }).then((r) => json<Note>(r))

/**
 * Archives a Note for everyone, keeping its text and Attachments. Not an edit.
 * Returns the Note to show next: the Latest edited note, or a new empty one.
 */
export const archiveNote = (id: number): Promise<Note> =>
  connection.fetch(`/api/notes/${id}/archive`, { method: 'POST' }).then((r) => json<Note>(r))

/** Makes an Archived note an ordinary Note again, for everyone. Not an edit. Returns the Note. */
export const unarchiveNote = (id: number): Promise<Note> =>
  connection.fetch(`/api/notes/${id}/unarchive`, { method: 'POST' }).then((r) => json<Note>(r))
