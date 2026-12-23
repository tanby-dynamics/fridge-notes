// Safe schema upgrades (#19): opens the database and brings it to the latest
// schema, or throws and leaves it exactly as it was. In order:
//   1. a database newer than the build is refused before anything writes;
//   2. a non-empty database with migrations pending is copied to
//      fridge-notes.pre-v<N>.db first (N = the version it is upgraded to),
//      and nothing migrates if the copy fails;
//   3. every pending migration runs in one transaction (see migrator.ts).
import type { FastifyBaseLogger } from 'fastify'
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { openDatabase, type Db } from './database.js'
import { migrate, schemaVersion, type Migration } from './migrator.js'

/** The database can't be upgraded safely. It was left unchanged. */
export class SchemaUpgradeError extends Error {
  override name = 'SchemaUpgradeError'
}

export function preMigrationCopyName(version: number): string {
  return `fridge-notes.pre-v${version}.db`
}

const PRE_MIGRATION_COPY = /^fridge-notes\.pre-v\d+\.db$/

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
      throw new SchemaUpgradeError(
        `database is at schema version ${current}, this build knows up to ${latest}: ` +
          'run a newer image, or restore the pre-migration copy',
      )
    }
    if (current < latest && !isEmpty(db)) takePreMigrationCopy(db, dataDir, latest, log)
    const schema = migrate(db, migrations)
    if (schema !== current) log.info({ from: current, to: schema }, 'schema migrated')
    return { db, schema }
  } catch (err) {
    db.close()
    log.error({ err }, 'schema upgrade failed, database left unchanged')
    throw err
  }
}

function isEmpty(db: Db): boolean {
  return schemaVersion(db) === 0 && db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get() === undefined
}

/**
 * VACUUM INTO a consistent copy, then delete older copies, so only the latest
 * is kept. A stale file of the same name (from an upgrade that failed after
 * its copy) is replaced. Throws, having migrated nothing, if the copy fails.
 */
function takePreMigrationCopy(db: Db, dataDir: string, version: number, log: FastifyBaseLogger) {
  const name = preMigrationCopyName(version)
  const path = join(dataDir, name)
  try {
    rmSync(path, { force: true })
    db.prepare('VACUUM INTO ?').run(path)
  } catch (err) {
    try {
      rmSync(path, { force: true }) // a partial copy, e.g. on a full disk
    } catch {
      // Whatever stands there isn't ours to remove.
    }
    const why = err instanceof Error ? err.message : String(err)
    throw new SchemaUpgradeError(`pre-migration copy ${name} failed, nothing was migrated: ${why}`, {
      cause: err,
    })
  }
  for (const old of readdirSync(dataDir)) {
    if (old !== name && PRE_MIGRATION_COPY.test(old)) rmSync(join(dataDir, old), { force: true })
  }
  log.info({ copy: name }, 'pre-migration copy taken')
}
