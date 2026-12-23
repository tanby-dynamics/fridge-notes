import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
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
  mkdirSync(dataDir, { recursive: true })
  const db = new Database(join(dataDir, DB_FILENAME))
  db.pragma(`journal_size_limit = ${JOURNAL_SIZE_LIMIT_BYTES}`)
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  return db
}
