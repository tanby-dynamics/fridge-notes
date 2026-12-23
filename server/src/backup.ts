// Online backup (#32): `node backup.js <target>` writes a consistent, compacted
// copy of DATA_DIR's database to <target> with VACUUM INTO, while the server
// keeps running and writing. Meant for `docker exec`, so it's a plain command:
// a line on stdout on success, a line on stderr and a non-zero exit on failure.
// It never overwrites, rotates or deletes backups; that's the operator's cron.
import Database from 'better-sqlite3'
import { existsSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ConfigError, loadConfig } from './config.js'
import { DB_FILENAME } from './db/database.js'

function fail(message: string, status = 1): never {
  process.stderr.write(`backup failed: ${message}\n`)
  process.exit(status)
}

const arg = process.argv[2]
if (!arg || process.argv.length > 3) {
  process.stderr.write('usage: node backup.js <target.db>, e.g. node backup.js /backups/fridge-notes-2026-01-31.db\n')
  process.exit(2)
}
const target = resolve(arg)

let dataDir: string
try {
  dataDir = loadConfig().dataDir
} catch (err) {
  if (err instanceof ConfigError) fail(`invalid configuration: ${err.message}`)
  throw err
}

const source = join(dataDir, DB_FILENAME)
if (!existsSync(source)) fail(`there is no database at ${source}`)
if (existsSync(target)) fail(`${target} already exists; backups never overwrite, so choose a new name`)

let db: Database.Database
try {
  db = new Database(source, { fileMustExist: true })
  db.pragma('busy_timeout = 5000')
} catch (err) {
  fail(`could not open ${source}: ${reason(err)}`)
}

try {
  db.prepare('VACUUM INTO ?').run(target)
} catch (err) {
  try {
    rmSync(target, { force: true }) // a partial copy, e.g. on a full disk
  } catch {
    // Nothing we wrote is there to remove.
  }
  const uid = process.getuid?.()
  fail(
    `could not write ${target}: ${reason(err)}. ` +
      `Check that its directory exists, is writable${uid === undefined ? '' : ` by uid ${uid}`} ` +
      'and has free space about the size of the database.',
  )
} finally {
  db.close()
}

process.stdout.write(`backed up ${source} to ${target} (${statSync(target).size} bytes)\n`)

function reason(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  return 'code' in err ? `${err.message} (${String(err.code)})` : err.message
}
