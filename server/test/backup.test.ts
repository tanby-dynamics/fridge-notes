// The backup seam: the online backup command an operator runs with
// `docker exec fridge-notes node backup.js /backups/<name>.db`, run here as a
// child process against the data directory of a running app.
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startApp, tempDataDir } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

const serverDir = join(import.meta.dirname, '..')

/** Runs the backup command without blocking, so the app can keep writing. */
function runBackup(dataDir: string, ...args: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/backup.ts', ...args], {
      cwd: serverDir,
      env: { ...process.env, DATA_DIR: dataDir },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

async function createNote(app: App, note: { title: string | null; body: string }) {
  const created = await app.inject({ method: 'POST', url: '/api/notes' })
  expect(created.statusCode).toBe(201)
  const { id } = created.json()
  const saved = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: note })
  expect(saved.statusCode).toBe(200)
  return id as number
}

async function listTitles(app: App): Promise<Array<string | null>> {
  const res = await app.inject({ method: 'GET', url: '/api/notes' })
  expect(res.statusCode).toBe(200)
  return res.json().map((n: { title: string | null }) => n.title)
}

describe('backing up a running database', () => {
  it('makes a copy that opens as a data directory and holds the Notes, while writes continue', async () => {
    const { app, dataDir } = await startApp()
    await createNote(app, { title: 'Shopping', body: 'milk\neggs' })
    await createNote(app, { title: 'Wi-Fi', body: 'guest password: fridge' })
    const target = join(tempDataDir(), 'nightly.db')

    let writing = true
    let writes = 0
    const writer = (async () => {
      while (writing) {
        await createNote(app, { title: `Busy ${writes}`, body: 'written during the backup' })
        writes++
      }
    })()
    const result = await runBackup(dataDir, target)
    writing = false
    await writer

    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(writes).toBeGreaterThan(0)

    // Restore it, as the README says: the copy becomes fridge-notes.db.
    const restored = tempDataDir()
    copyFileSync(target, join(restored, 'fridge-notes.db'))
    const { app: restoredApp } = await startApp({ dataDir: restored })
    const titles = await listTitles(restoredApp)
    expect(titles).toEqual(expect.arrayContaining(['Shopping', 'Wi-Fi']))
  })

  it('exits non-zero with a clear message when the target cannot be written', async () => {
    const { dataDir } = await startApp()
    const notADirectory = join(tempDataDir(), 'a-file')
    writeFileSync(notADirectory, '')
    const target = join(notADirectory, 'nightly.db')

    const result = await runBackup(dataDir, target)

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain(`backup failed: could not write ${target}`)
    expect(existsSync(target)).toBe(false)
  })
})
