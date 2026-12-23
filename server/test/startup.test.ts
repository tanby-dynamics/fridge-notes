// The process seam: the real entry point, run as a child process, for what only
// an operator sees: the exit code and the fatal log line. A failure here never
// gets as far as listening, so these tests don't open a port.
import Database from 'better-sqlite3'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { migrations } from '../src/db/migrations/index.js'
import { startApp, tempDataDir } from './harness.js'

const serverDir = join(import.meta.dirname, '..')

function runServer(dataDir: string) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: serverDir,
    env: { ...process.env, DATA_DIR: dataDir, PORT: '3919', LOG_LEVEL: 'silent' },
    encoding: 'utf8',
    timeout: 30_000,
  })
  // Every log line, the fatal one included, is JSON on stdout (#18).
  return { status: result.status, stdout: result.stdout }
}

describe('starting the server', () => {
  it('exits non-zero with the downgrade message on a database newer than the build', async () => {
    const { dataDir, close } = await startApp()
    await close()
    const db = new Database(join(dataDir, 'fridge-notes.db'))
    db.pragma(`user_version = ${migrations.length + 1}`)
    db.close()
    const before = readFileSync(join(dataDir, 'fridge-notes.db'))

    const { status, stdout } = runServer(dataDir)

    expect(status).not.toBe(0)
    expect(stdout).toContain(
      `database is at schema version ${migrations.length + 1}, this build knows up to ${migrations.length}: ` +
        'run a newer image, or restore the pre-migration copy',
    )
    expect(readFileSync(join(dataDir, 'fridge-notes.db')).equals(before)).toBe(true)
  })

  it('exits non-zero naming the migration when one fails, leaving the old version', () => {
    // A database at version 0 that already has a `notes` table, so migration 1 fails.
    const dataDir = tempDataDir()
    const db = new Database(join(dataDir, 'fridge-notes.db'))
    db.exec('CREATE TABLE notes (anything TEXT)')
    db.close()

    const { status, stdout } = runServer(dataDir)

    expect(status).not.toBe(0)
    expect(stdout).toMatch(/migration 1 \(0001-notes\) failed: .*notes already exists/)
    const after = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
    try {
      expect(after.pragma('user_version', { simple: true })).toBe(0)
    } finally {
      after.close()
    }
  })
})
