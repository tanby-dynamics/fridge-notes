// Migrator: forward-only numbered migrations, recorded in PRAGMA user_version.
// Runs synchronously at startup, before the server listens.
import type { Db } from './database.js'

export interface Migration {
  /** 1, 2, 3… in order, with no gaps. The schema version after it runs. */
  version: number
  name: string
  /**
   * Optional, and only for database-level pragmas that SQLite refuses or
   * ignores inside a transaction (journal_mode, and auto_vacuum before the
   * first table exists). Runs just before the migration transaction.
   */
  beforeTransaction?: (db: Db) => void
  /** Runs inside the one transaction shared by all pending migrations. */
  up: (db: Db) => void
}

export function schemaVersion(db: Db): number {
  return db.pragma('user_version', { simple: true }) as number
}

/**
 * Applies every migration newer than the database's user_version. All pending
 * migrations and the user_version bump run in one transaction.
 * Returns the schema version afterwards.
 */
export function migrate(db: Db, migrations: readonly Migration[]): number {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`migration list out of order at ${m.name}`)
  })
  const current = schemaVersion(db)
  const pending = migrations.filter((m) => m.version > current)
  if (pending.length === 0) return current

  for (const m of pending) step(m, () => m.beforeTransaction?.(db))
  db.transaction(() => {
    for (const m of pending) step(m, () => m.up(db))
    db.pragma(`user_version = ${pending.at(-1)!.version}`)
  })()
  return schemaVersion(db)
}

/** A migration threw. The transaction was rolled back, so nothing changed. */
export class MigrationError extends Error {
  override name = 'MigrationError'
  constructor(
    readonly migration: Migration,
    readonly reason: unknown,
  ) {
    const why = reason instanceof Error ? reason.message : String(reason)
    super(`migration ${migration.version} (${migration.name}) failed: ${why}`, { cause: reason })
  }
}

function step(m: Migration, run: () => void): void {
  try {
    run()
  } catch (err) {
    throw err instanceof MigrationError ? err : new MigrationError(m, err)
  }
}
