// Safe schema upgrades (#19): a failed upgrade leaves the database as it was,
// a copy is taken before migrating, and a newer database is never touched.
// Failing and extra migrations are injected through buildApp's `migrations`
// option (fault injection), on top of the real ones.
import Database from 'better-sqlite3'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import yazl from 'yazl'
import { openDatabase } from '../src/db/database.js'
import { migrate, type Migration } from '../src/db/migrator.js'
import { migrations as realMigrations } from '../src/db/migrations/index.js'
import { saveNote, startApp, tempDataDir } from './harness.js'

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
    const { dataDir, id } = databaseWithANoteAt(4, (db, noteId) =>
      db.prepare('INSERT INTO current_note (id, note_id) VALUES (1, ?)').run(noteId),
    )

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
    const { dataDir, id } = databaseWithANoteAt(5)

    const { app } = await startApp({ dataDir })

    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()).toMatchObject({ archived: false })
    expect((await app.inject({ method: 'GET', url: '/api/notes' })).json()).toEqual([
      expect.objectContaining({ id, archived: false }),
    ])
    expect((await app.inject({ method: 'GET', url: '/api/notes?q=milk' })).json()).toHaveLength(1)
    expect((await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().id).toBe(id)
  })
})

describe('upgrading a database from before Restore', () => {
  it('keeps every Attachment, its bytes and its Note, and deleting the Note still takes them', async () => {
    // Schema 6 is the last one where every Attachment row needs a Note (#55).
    const { dataDir, id } = databaseWithANoteAt(6, (db, noteId) => {
      const now = new Date().toISOString()
      const attachment = Number(
        db
          .prepare(
            `INSERT INTO attachments (note_id, kind, filename, mime_type, size, created_at, status)
             VALUES (?, 'file', 'list.txt', 'text/plain', 5, ?, 'complete')`,
          )
          .run(noteId, now).lastInsertRowid,
      )
      db.prepare('INSERT INTO attachment_chunks (attachment_id, seq, data) VALUES (?, 0, ?)').run(attachment, Buffer.from('bread'))
    })

    const { app } = await startApp({ dataDir })

    const [attachment] = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json().attachments
    expect(attachment).toMatchObject({ filename: 'list.txt', size: 5 })
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${attachment.id}` })).body).toBe('bread')
    expect((await app.inject({ method: 'DELETE', url: `/api/notes/${id}` })).statusCode).toBe(200)
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${attachment.id}` })).statusCode).toBe(404)
    const db = new Database(join(dataDir, DB), { readonly: true })
    try {
      expect(db.prepare('SELECT count(*) AS n FROM attachment_chunks').get()).toEqual({ n: 0 })
    } finally {
      db.close()
    }
  })
})

describe('upgrading a database from before restored saves', () => {
  it('counts every existing Note as saved here: it still wins a tie with a restored Note for the Latest edited note', async () => {
    // Schema 7 is the last one that doesn't know which saves a Restore made.
    const { dataDir, id } = databaseWithANoteAt(7)
    const { app } = await startApp({ dataDir })
    const { createdAt, updatedAt } = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    const zip = await new Promise<Buffer>((resolve) => {
      const z = new yazl.ZipFile()
      const notes = [{ title: 'Tied', body: '', createdAt, updatedAt, archived: false, attachments: [] }]
      z.addBuffer(Buffer.from(JSON.stringify({ version: 1, createdAt: updatedAt, notes })), 'notes.json')
      z.end()
      const parts: Buffer[] = []
      z.outputStream.on('data', (p: Buffer) => parts.push(p)).on('end', () => resolve(Buffer.concat(parts)))
    })

    const res = await app.inject({ method: 'POST', url: '/api/restore?mode=keep-both', headers: { 'content-type': 'application/zip' }, payload: zip })

    expect(res.json()).toMatchObject({ added: 1 })
    expect((await app.inject({ method: 'GET', url: '/api/notes/latest' })).json().id).toBe(id)
  })
})

describe('upgrading a database whose Note ids could be reused', () => {
  it('keeps every Note with its id, Attachments, saveIds and search row, and deleting the Note still takes them', async () => {
    // Schema 9 is the last one that gives a new Note the id of a deleted newest one (ADR 0005).
    const { dataDir, id } = databaseWithANoteAt(9, (db, noteId) => {
      const now = new Date().toISOString()
      const attachment = Number(
        db
          .prepare(
            `INSERT INTO attachments (note_id, kind, filename, mime_type, size, created_at, status)
             VALUES (?, 'file', 'list.txt', 'text/plain', 5, ?, 'complete')`,
          )
          .run(noteId, now).lastInsertRowid,
      )
      db.prepare('INSERT INTO attachment_chunks (attachment_id, seq, data) VALUES (?, 0, ?)').run(attachment, Buffer.from('bread'))
      db.prepare("INSERT INTO save_ids (save_id, note_id) VALUES ('tab-a.1', ?)").run(noteId)
    })

    const { app } = await startApp({ dataDir })

    const got = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(got).toMatchObject({ id, title: 'Milk', body: 'and eggs', revision: 1 })
    const [attachment] = got.attachments
    expect((await app.inject({ method: 'GET', url: `/api/attachments/${attachment.id}` })).body).toBe('bread')
    expect((await app.inject({ method: 'GET', url: '/api/notes?q=milk' })).json()).toEqual([expect.objectContaining({ id })])
    // Sent again by its saveId, the save is known to have gone through.
    const again = await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title: 'Milk', body: 'and eggs', baseRevision: 0, saveId: 'tab-a.1' },
    })
    expect(again.statusCode).toBe(200)

    const newest = (await app.inject({ method: 'POST', url: '/api/notes' })).json().id
    await app.inject({ method: 'DELETE', url: `/api/notes/${newest}` })
    expect((await app.inject({ method: 'POST', url: '/api/notes' })).json().id).not.toBe(newest)

    await app.inject({ method: 'DELETE', url: `/api/notes/${id}` })

    expect((await app.inject({ method: 'GET', url: `/api/attachments/${attachment.id}` })).statusCode).toBe(404)
    const db = new Database(join(dataDir, DB), { readonly: true })
    try {
      expect(db.prepare('SELECT count(*) AS n FROM attachment_chunks').get()).toEqual({ n: 0 })
      expect(db.prepare('SELECT count(*) AS n FROM save_ids').get()).toEqual({ n: 0 })    } finally {
      db.close()
    }
  })
})

describe('upgrading a database from before Version due times', () => {
  it('counts the 30 minutes to the next Version from the newest one kept', async () => {
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    // Made two hours ago, saved five minutes ago, and a Version kept 20 minutes ago.
    const { dataDir, id } = databaseWithANoteAt(11, (db, noteId) => {
      db.prepare('UPDATE notes SET created_at = ?, updated_at = ? WHERE id = ?').run(ago(120), ago(5), noteId)
      db.prepare("INSERT INTO versions (note_id, title, body, kept_at) VALUES (?, 'Milk', 'and', ?)").run(noteId, ago(20))
    })

    const { app } = await startApp({ dataDir })
    expect((await saveNote(app, id, { title: 'Milk', body: 'and eggs and bread' })).statusCode).toBe(200)

    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}/versions` })).json()).toHaveLength(1)
  })
})

/**
 * A data directory at an older schema `version`, made by the real migrations,
 * holding one Note titled "Milk". Today's store can't run against an old
 * schema, so the Note is written by hand at schema 1, which never changes, and
 * the later migrations up to `version` carry it forward as they would a real
 * database's. `atVersion` then adds what that version's app would have written.
 */
function databaseWithANoteAt(
  version: number,
  atVersion?: (db: Database.Database, noteId: number) => void,
): { dataDir: string; id: number } {
  const dataDir = tempDataDir()
  const db = openDatabase(dataDir)
  try {
    migrate(db, realMigrations.slice(0, 1))
    const now = new Date().toISOString()
    const id = Number(
      db
        .prepare("INSERT INTO notes (title, body, created_at, updated_at) VALUES ('Milk', 'and eggs', ?, ?)")
        .run(now, now).lastInsertRowid,
    )
    migrate(db, realMigrations.slice(0, version))
    atVersion?.(db, id)
    return { dataDir, id }
  } finally {
    db.close()
  }
}

/** A data directory at the latest schema, holding one Note titled "Milk". */
async function databaseWithANote(): Promise<string> {
  const { app, dataDir, close } = await startApp()
  const { id } = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()
  const res = await saveNote(app, id, { title: 'Milk', body: 'and eggs' })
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
