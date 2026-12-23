// Safe schema upgrades (#19): opens the database and brings it to the latest
// schema, or throws and leaves it exactly as it was.
import type { FastifyBaseLogger } from 'fastify'
import { openDatabase, type Db } from './database.js'
import { migrate, schemaVersion, type Migration } from './migrator.js'

/** The database can't be upgraded safely. It was left unchanged. */
export class SchemaUpgradeError extends Error {
  override name = 'SchemaUpgradeError'
}

/**
 * Opens the database in `dataDir` and applies every pending migration.
 * On any failure the connection is closed and the error rethrown.
 */
export function openUpgradedDatabase(
  dataDir: string,
  migrations: readonly Migration[],
  log: FastifyBaseLogger,
): { db: Db; schema: number } {
  const db = openDatabase(dataDir)
  try {
    const current = schemaVersion(db)
    const latest = migrations.length
    if (current > latest) {
      // Checked before anything writes, so a downgrade can never touch the file.
      throw new SchemaUpgradeError(
        `database is at schema version ${current}, this build knows up to ${latest}: ` +
          'run a newer image, or restore the pre-migration copy',
      )
    }
    const schema = migrate(db, migrations)
    return { db, schema }
  } catch (err) {
    db.close()
    log.error({ err }, 'schema upgrade failed, database left unchanged')
    throw err
  }
}
