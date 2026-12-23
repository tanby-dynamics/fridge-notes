// Safe schema upgrades (#19): a failed upgrade leaves the database as it was,
// a copy is taken before migrating, and a newer database is never touched.
// Failing and extra migrations are injected through buildApp's `migrations`
// option (fault injection), on top of the real ones.
import Database from 'better-sqlite3'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Migration } from '../src/db/migrator.js'
import { migrations as realMigrations } from '../src/db/migrations/index.js'
import { startApp, tempDataDir } from './harness.js'

const DB = 'fridge-notes.db'

function migration(version: number, up: Migration['up']): Migration {
  return { version, name: `${String(version).padStart(4, '0')}-test`, up }
}

const failing = (version: number) =>
  migration(version, () => {
    throw new Error('boom from the test migration')
  })

/** What an operator could inspect with the sqlite3 CLI: version and schema. */
function inspect(dataDir: string, file = DB) {
  const db = new Database(join(dataDir, file), { readonly: true })
  try {
    return {
      version: db.pragma('user_version', { simple: true }) as number,
      schema: db.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all(),
    }
  } finally {
    db.close()
  }
}

describe('a failing migration', () => {
  it('leaves user_version and the schema unchanged, and startup fails naming the migration', async () => {
    const dataDir = tempDataDir()

    await expect(
      startApp({ dataDir, migrations: [...realMigrations, failing(2)] }),
    ).rejects.toThrow(/migration 2 .*boom from the test migration/)

    expect(inspect(dataDir)).toEqual({ version: 0, schema: [] })
  })

  it('rolls back the earlier pending migrations too, on an existing database', async () => {
    const first = await startApp()
    await first.close()
    const before = inspect(first.dataDir)

    const extra = migration(2, (db) => db.exec('CREATE TABLE extra (id INTEGER PRIMARY KEY)'))
    await expect(
      startApp({ dataDir: first.dataDir, migrations: [...realMigrations, extra, failing(3)] }),
    ).rejects.toThrow(/migration 3 /)

    expect(inspect(first.dataDir)).toEqual(before)
  })
})

describe('a database newer than the build', () => {
  it('refuses to start with the downgrade message and leaves the file byte-for-byte unchanged', async () => {
    const dataDir = await databaseAtVersion(realMigrations.length + 2)
    const before = readFileSync(join(dataDir, DB))

    const latest = realMigrations.length
    await expect(startApp({ dataDir })).rejects.toThrow(
      `database is at schema version ${latest + 2}, this build knows up to ${latest}: ` +
        'run a newer image, or restore the pre-migration copy',
    )

    expect(readFileSync(join(dataDir, DB)).equals(before)).toBe(true)
    expect(preMigrationCopies(dataDir)).toEqual([])
  })
})

/** A data directory whose database is at the latest schema, then relabelled `version`. */
async function databaseAtVersion(version: number): Promise<string> {
  const { dataDir, close } = await startApp()
  await close()
  const db = new Database(join(dataDir, DB))
  db.pragma(`user_version = ${version}`)
  db.close()
  return dataDir
}

function preMigrationCopies(dataDir: string): string[] {
  return readdirSync(dataDir).filter((f) => f.startsWith('fridge-notes.pre-'))
}
