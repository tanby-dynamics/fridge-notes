import Database from 'better-sqlite3'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Db = Database.Database

export const DB_FILENAME = 'fridge-notes.db'

/** WAL is capped at this size after each checkpoint. */
const JOURNAL_SIZE_LIMIT_BYTES = 64 * 1024 * 1024

/**
 * Opens the one database file in the data directory, creating it if needed.
 * Connection-level settings go here, because SQLite doesn't persist them.
 * Database-level settings (auto_vacuum, WAL) belong to migration 0001.
 */
export function openDatabase(dataDir: string): Db {
  assertWritable(dataDir)
  const db = new Database(join(dataDir, DB_FILENAME))
  db.pragma(`journal_size_limit = ${JOURNAL_SIZE_LIMIT_BYTES}`)
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  return db
}

export class DataDirError extends Error {
  override name = 'DataDirError'
}

/**
 * Creates the data directory if needed and proves it's writable by writing a
 * probe file, which catches read-only mounts and wrong ownership alike (the
 * image runs as uid 1000). SQLite's own errors for these are unclear.
 */
function assertWritable(dataDir: string) {
  const probe = join(dataDir, `.write-test-${process.pid}`)
  try {
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(probe, '')
    rmSync(probe)
  } catch (err) {
    const reason = err instanceof Error && 'code' in err ? String(err.code) : String(err)
    throw new DataDirError(
      `DATA_DIR ${dataDir} is not ${writableByUs()} (${reason}). ` +
        'Make it writable: for a bind mount, chown 1000:1000 the host directory or set the container\'s user: to its owner.',
    )
  }
}

/**
 * The disk is full: SQLite's SQLITE_FULL (the disk, or the database's size
 * limit; better-sqlite3 names its result codes), or the filesystem's ENOSPC
 * (a Restore's temporary file).
 */
export const isDiskFull = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && (err.code === 'SQLITE_FULL' || err.code === 'ENOSPC')

/** "writable", and by whom when the platform says: the image runs as uid 1000. */
export function writableByUs(): string {
  const uid = process.getuid?.()
  return uid === undefined ? 'writable' : `writable by uid ${uid}`
}

/**
 * Writes a consistent, compacted copy of the database to `path` with VACUUM
 * INTO, while other connections keep writing. On failure (a full disk, say)
 * the partial copy is removed before the error is rethrown.
 */
export function vacuumInto(db: Db, path: string): void {
  try {
    db.prepare('VACUUM INTO ?').run(path)
  } catch (err) {
    try {
      rmSync(path, { force: true })
    } catch {
      // Whatever stands there isn't ours to remove.
    }
    throw err
  }
}

/** Returns freed pages to the filesystem (auto_vacuum is INCREMENTAL, ADR 0001). */
export const reclaimSpace = (db: Db): void => {
  db.pragma('incremental_vacuum')
}
