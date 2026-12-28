// Safe schema upgrades (#19): a failed upgrade leaves the database as it was,
// a copy is taken before migrating, and a newer database is never touched.
// Failing and extra migrations are injected through buildApp's `migrations`
// option (fault injection), on top of the real ones.
import Database from 'better-sqlite3'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Migration } from '../src/db/migrator.js'
import { migrations as realMigrations } from '../src/db/migrations/index.js'
import { startApp, tempDataDir } from './harness.js'

const DB = 'fridge-notes.db'
/** The latest real schema version; injected migrations come after it. */
const N = realMigrations.length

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
      startApp({ dataDir, migrations: [...realMigrations, failing(N + 1)] }),
    ).rejects.toThrow(new RegExp(`migration ${N + 1} .*boom from the test migration`))

    expect(inspect(dataDir)).toEqual({ version: 0, schema: [] })
  })

  it('rolls back the earlier pending migrations too, on an existing database', async () => {
    const first = await startApp()
    await first.close()
    const before = inspect(first.dataDir)

    const extra = migration(N + 1, (db) => db.exec('CREATE TABLE extra (id INTEGER PRIMARY KEY)'))
    await expect(
      startApp({ dataDir: first.dataDir, migrations: [...realMigrations, extra, failing(N + 2)] }),
    ).rejects.toThrow(`migration ${N + 2} `)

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

describe('the pre-migration copy', () => {
  const v2 = migration(N + 1, (db) => db.exec('CREATE TABLE v2 (id INTEGER PRIMARY KEY)'))
  const v3 = migration(N + 2, (db) => db.exec('CREATE TABLE v3 (id INTEGER PRIMARY KEY)'))

  it('is not made for a fresh database', async () => {
    const { dataDir } = await startApp({ migrations: [...realMigrations, v2] })

    expect(preMigrationCopies(dataDir)).toEqual([])
  })

  it('is made as fridge-notes.pre-v<N>.db, holding the database as it was', async () => {
    const dataDir = await databaseWithANote()
    const before = inspect(dataDir)

    const { app } = await startApp({ dataDir, migrations: [...realMigrations, v2] })

    expect(preMigrationCopies(dataDir)).toEqual([`fridge-notes.pre-v${N + 1}.db`])
    expect(inspect(dataDir, `fridge-notes.pre-v${N + 1}.db`)).toEqual(before)
    expect(inspect(dataDir).version).toBe(N + 1)
    expect((await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().title).toBe('Milk')
  })

  it('keeps only the latest copy', async () => {
    const dataDir = await databaseWithANote()
    const once = await startApp({ dataDir, migrations: [...realMigrations, v2] })
    await once.close()

    await startApp({ dataDir, migrations: [...realMigrations, v2, v3] })

    expect(preMigrationCopies(dataDir)).toEqual([`fridge-notes.pre-v${N + 2}.db`])
    expect(inspect(dataDir, `fridge-notes.pre-v${N + 2}.db`).version).toBe(N + 1)
  })

  it('is not made, and nothing is touched, when nothing is pending', async () => {
    const dataDir = await databaseWithANote()

    await startApp({ dataDir })

    expect(preMigrationCopies(dataDir)).toEqual([])
  })

  it('blocks the upgrade when it fails: no migration runs', async () => {
    const dataDir = await databaseWithANote()
    const before = inspect(dataDir)
    // Something the copy can't be written over stands where it would go.
    mkdirSync(join(dataDir, `fridge-notes.pre-v${N + 1}.db`, 'in-the-way'), { recursive: true })

    await expect(
      startApp({ dataDir, migrations: [...realMigrations, v2] }),
    ).rejects.toThrow(`pre-migration copy fridge-notes.pre-v${N + 1}.db failed`)

    expect(inspect(dataDir)).toEqual(before)
  })
})

describe('upgrading a database that has a shared Current note', () => {
  it('drops the shared pointer and keeps every Note', async () => {
    // Schema 4 is the last one with the shared Current note (#44).
    const { dataDir, id } = await databaseWithANoteAt(4, (db, noteId) => {
      db.exec('ALTER TABLE notes DROP COLUMN archived_at')
      db.exec('CREATE TABLE current_note (id INTEGER PRIMARY KEY CHECK (id = 1), note_id INTEGER NOT NULL REFERENCES notes(id))')
      db.prepare('INSERT INTO current_note (id, note_id) VALUES (1, ?)').run(noteId)
    })

    const { app } = await startApp({ dataDir })

    const tables = inspect(dataDir).schema.map((row) => (row as { name: string }).name)
    expect(tables).not.toContain('current_note')
    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()).toMatchObject({
      title: 'Milk',
      body: 'and eggs',
    })
  })
})

describe('upgrading a database from before Archive', () => {
  it('leaves every existing Note unarchived, in the list and search', async () => {
    // Schema 5 is the last one without Archive (#49).
    const { dataDir, id } = await databaseWithANoteAt(5, (db) => db.exec('ALTER TABLE notes DROP COLUMN archived_at'))

    const { app } = await startApp({ dataDir })

    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()).toMatchObject({ archived: false })
    expect((await app.inject({ method: 'GET', url: '/api/notes' })).json()).toEqual([
      expect.objectContaining({ id, archived: false }),
    ])
    expect((await app.inject({ method: 'GET', url: '/api/notes?q=milk' })).json()).toHaveLength(1)
    expect((await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().id).toBe(id)
  })
})

/**
 * A data directory holding one Note titled "Milk", at an older schema
 * `version`. Today's store can't run against an old schema, so the Note is
 * made at the latest one and `rollBack` then undoes the later migrations.
 */
async function databaseWithANoteAt(
  version: number,
  rollBack: (db: Database.Database, noteId: number) => void,
): Promise<{ dataDir: string; id: number }> {
  const { app, dataDir, close } = await startApp()
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: 'Milk', body: 'and eggs' } })
  await close()
  const db = new Database(join(dataDir, DB))
  try {
    rollBack(db, id)
    db.pragma(`user_version = ${version}`)
  } finally {
    db.close()
  }
  return { dataDir, id }
}

/** A data directory at the latest schema, holding one Note titled "Milk". */
async function databaseWithANote(): Promise<string> {
  const { app, dataDir, close } = await startApp()
  const { id } = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()
  const res = await app.inject({
    method: 'PUT',
    url: `/api/notes/${id}`,
    payload: { title: 'Milk', body: 'and eggs' },
  })
  expect(res.statusCode).toBe(200)
  await close()
  return dataDir
}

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
