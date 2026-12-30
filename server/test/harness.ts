// The API seam: the real Fastify app, driven in process with `inject`, against a
// fresh temp DATA_DIR and real SQLite. Every test gets its own data directory.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { NoteText } from '@fridge-notes/shared'
import { afterEach, expect } from 'vitest'
import { buildApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import type { Db } from '../src/db/database.js'
import type { Migration } from '../src/db/migrator.js'
import { TEST_CLOCK_PATH } from '../src/http/test-clock.js'
import type { Timers } from '../src/pdf/exporter.js'

type App = Awaited<ReturnType<typeof buildApp>>

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!()
})

/** A fresh, empty data directory, removed after the test. */
export function tempDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fridge-notes-test-'))
  cleanups.push(async () => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/**
 * Builds the app against a data directory (a fresh temp one by default).
 * `env` is passed through config parsing, so tests exercise the real defaults.
 * The app is closed after the test.
 */
export async function startApp(
  options: {
    dataDir?: string
    env?: Record<string, string>
    /** Fault injection: replaces the real migration list. */
    migrations?: readonly Migration[]
    /** Fault injection: runs on the app's database connection once it's migrated. */
    configureDatabase?: (db: Db) => void
    /** The PDF exporter's timers, for ones moved on by hand. */
    pdfTimers?: Timers
  } = {},
): Promise<{ app: App; dataDir: string; close: () => Promise<void>; logs: LogLine[] }> {
  const dataDir = options.dataDir ?? tempDataDir()
  const config = loadConfig({ LOG_LEVEL: 'silent', ...options.env, DATA_DIR: dataDir })
  const logs: LogLine[] = []
  const app = await buildApp(config, {
    migrations: options.migrations,
    configureDatabase: options.configureDatabase,
    pdfTimers: options.pdfTimers,
    logStream: captureLogs(logs),
  })
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    await app.close()
  }
  // Registered after tempDataDir, so it runs first (cleanups pop in reverse).
  cleanups.push(close)
  return { app, dataDir, close, logs }
}

/** A minute, in ms: what the server's clock is moved on by in the Versions tests. */
export const MINUTE = 60_000

/** An app whose clock can be moved on by hand (TEST_CLOCK, advanceClock). */
export const startWithClock = () => startApp({ env: { TEST_CLOCK: '1' } })

/** A Note's Versions as Previous versions lists them, newest first (ADR 0006). */
export async function versionsOf(app: App, id: number): Promise<Array<{ id: number; keptAt: string }>> {
  const res = await app.inject({ method: 'GET', url: `/api/notes/${id}/versions` })
  expect(res.statusCode).toBe(200)
  return res.json()
}

/** One of a Note's Versions, as the response comes back. */
export const versionOf = (app: App, id: number, versionId: number) =>
  app.inject({ method: 'GET', url: `/api/notes/${id}/versions/${versionId}` })

/** The text of each of a Note's Versions, newest first. */
export const bodiesOfVersions = async (app: App, id: number): Promise<string[]> =>
  Promise.all((await versionsOf(app, id)).map(async (v) => (await versionOf(app, id, v.id)).json().body))

/** Waits a moment: times are stored to the millisecond, so this keeps one edit clearly after another. */
export const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

/**
 * Moves the server's clock on by `ms`, through the test clock (an app started
 * with TEST_CLOCK). Returns the server's time after the move.
 */
export async function advanceClock(app: App, ms: number): Promise<{ now: string }> {
  const res = await app.inject({ method: 'POST', url: TEST_CLOCK_PATH, payload: { advanceMs: ms } })
  expect(res.statusCode).toBe(200)
  return res.json()
}

/** The Latest edited note (a new empty one on a fresh data directory), with its Attachments and Links. */
export async function getLatestNote(app: App) {
  const res = await app.inject({ method: 'GET', url: '/api/notes/latest' })
  expect(res.statusCode).toBe(200)
  return res.json()
}

/**
 * Saves a Note's Title and body through the API, started from its current
 * revision (read first), as a Device that's up to date saves it. The response
 * as it comes back; a Note that isn't there is a 404 save.
 */
export async function saveNote(app: App, id: number, content: NoteText) {
  const read = await app.inject({ method: 'GET', url: `/api/notes/${id}` })
  if (read.statusCode !== 200 && read.statusCode !== 404) throw new Error(`reading Note ${id} for its revision: ${read.statusCode}`)
  // A Note that isn't there has no revision; the save goes anyway, for its 404.
  const baseRevision: number = read.statusCode === 200 ? read.json().revision : 0
  return app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { ...content, baseRevision } })
}

/** Makes a Note with a Title (and body) through the API. It becomes the Latest edited note. */
export async function createNote(app: App, title: string, body = '') {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  const saved = await saveNote(app, id, { title, body })
  expect(saved.statusCode).toBe(200)
  return id as number
}

/** Archives a Note through the API; the response is the Note to show next. */
export const archiveNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/archive` })

/** Pins a Note through the API; the response is the Note, pinned. */
export const pinNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/pin` })

/** Unpins a Note through the API; the response is the Note, unpinned. */
export const unpinNote = (app: App, id: number) => app.inject({ method: 'POST', url: `/api/notes/${id}/unpin` })

/** The ids in the notes list, or in the results of searching for `q`, in order. */
export const listIds = async (app: App, q?: string): Promise<number[]> =>
  (await app.inject({ method: 'GET', url: q ? `/api/notes?q=${encodeURIComponent(q)}` : '/api/notes' }))
    .json()
    .map((n: { id: number }) => n.id)

/** One parsed JSON log line, as an operator would read it from stdout. */
export type LogLine = Record<string, unknown> & { level: number; msg: string }

/** A stream that parses each JSON line the logger writes into `into`. */
export function captureLogs(into: LogLine[]) {
  return {
    write(chunk: string) {
      for (const line of chunk.split('\n')) if (line.trim()) into.push(JSON.parse(line))
    },
  }
}

/** One multipart/form-data body holding a single file part. */
export function multipart(file: { filename: string; type?: string; bytes: Buffer }) {
  const boundary = '----fridge-notes-test-boundary'
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${file.filename}"\r\n` +
    `Content-Type: ${file.type ?? 'application/octet-stream'}\r\n\r\n`
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  }
}
