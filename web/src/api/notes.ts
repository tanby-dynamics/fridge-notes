// The client side of the HTTP API. Its list and search shapes are shared/src/api.ts.
import {
  INCLUDE_ARCHIVED,
  type Attachment,
  type ListOptions,
  type NoteSummary,
  type NoteText,
  type SaveOutcome as SharedSaveOutcome,
  type SaveRequest,
  type SearchResult,
  type Version,
  type VersionSummary,
} from '@fridge-notes/shared'
import { connection } from './connection'

export interface Note extends NoteText {
  id: number
  /** ISO 8601, UTC. */
  createdAt: string
  updatedAt: string
  revision: number
  /** Put away: never the Latest edited note, and left out of the notes list and search unless they ask for Archived notes. */
  archived: boolean
  /** Kept at the top of the notes list, and of search results it matches, for every Device. */
  pinned: boolean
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

/** A Note's Versions, newest first (ADR 0006). */
export const getVersions = (id: number): Promise<VersionSummary[]> =>
  connection.fetch(`/api/notes/${id}/versions`).then((r) => json<VersionSummary[]>(r))

/** One of a Note's Versions, with its Title and text. */
export const getVersion = (id: number, versionId: number): Promise<Version> =>
  connection.fetch(`/api/notes/${id}/versions/${versionId}`).then((r) => json<Version>(r))

/** Browsers refuse a keepalive request whose body is over 64 KiB, so a bigger one is sent without it. */
const KEEPALIVE_MAX_BYTES = 60 * 1024

/** A save that went through, or one refused because the Note changed since its base revision, with the Note as it is now. */
export type SaveOutcome = SharedSaveOutcome<Note>

/** How a save is sent. */
export interface SendOptions {
  /** For the last-chance save as the page goes away: the request outlives the page. */
  keepalive?: boolean
  /**
   * Names this save, so it can be sent again without being saved twice: the
   * server answers a save it has already been through with the Note as it
   * is now. Unsaved text kept in the browser uses it to find out whether a
   * save sent as its tab closed went through (unsaved-text.ts).
   */
  saveId?: string
  /** It's a Revert: the server keeps what it replaces as a Version (ADR 0006). */
  revert?: boolean
}

/**
 * Saves a Note, started from `baseRevision`: the revision of the text this tab
 * last got from the server. The server refuses it (409) if the Note has moved
 * on since, and sends its copy back to merge with (ADR 0005).
 */
export async function saveNote(
  id: number,
  text: NoteText,
  baseRevision: number,
  { keepalive = false, saveId, revert }: SendOptions = {},
): Promise<SaveOutcome> {
  const request: SaveRequest = {
    title: text.title,
    body: text.body,
    baseRevision,
    ...(saveId && { saveId }),
    ...(revert && { revert }),
  }
  const body = JSON.stringify(request)
  const res = await connection.fetch(`/api/notes/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: keepalive && new Blob([body]).size <= KEEPALIVE_MAX_BYTES,
  })
  if (res.status === 409) return { stale: (await res.json()) as Note }
  return { saved: await json<Note>(res) }
}

/** One Note on the server, as saving it needs it. */
export interface NoteServer {
  /** Fetches the server's copy. */
  getNote(): Promise<Note>
  /** Sends one save, started from `baseRevision`. */
  send(text: NoteText, baseRevision: number, options?: SendOptions): Promise<SaveOutcome>
}

export const noteServer = (id: number): NoteServer => ({
  getNote: () => getNote(id),
  send: (text, baseRevision, options) => saveNote(id, text, baseRevision, options),
})

const listQuery = (params: Record<string, string>, { includeArchived = false }: ListOptions) =>
  new URLSearchParams(includeArchived ? { ...params, archived: INCLUDE_ARCHIVED } : params).toString()

/** Every Note but the Archived ones (unless `includeArchived`): Pinned notes first, then the rest, each newest created first. */
export const listNotes = (options: ListOptions = {}): Promise<NoteSummary[]> => {
  const query = listQuery({}, options)
  return connection.fetch(query ? `/api/notes?${query}` : '/api/notes').then((r) => json<NoteSummary[]>(r))
}

/** The Notes matching `q` (every word must start a word), in the notes list's order. Archived notes only with `includeArchived`. */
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

/** Pins a Note to the top of the notes list, for everyone. Not an edit. Returns the Note. */
export const pinNote = (id: number): Promise<Note> =>
  connection.fetch(`/api/notes/${id}/pin`, { method: 'POST' }).then((r) => json<Note>(r))

/** Unpins a Note, back to its creation-date place, for everyone. Not an edit. Returns the Note. */
export const unpinNote = (id: number): Promise<Note> =>
  connection.fetch(`/api/notes/${id}/unpin`, { method: 'POST' }).then((r) => json<Note>(r))
