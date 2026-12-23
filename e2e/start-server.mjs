// Starts the built server (server/dist) on a fresh temp DATA_DIR, removed on exit.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = mkdtempSync(join(tmpdir(), 'fridge-notes-e2e-'))

const server = spawn(process.execPath, [join(root, 'server', 'dist', 'main.js')], {
  env: { ...process.env, DATA_DIR: dataDir, LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn' },
  stdio: 'inherit',
})

const cleanUp = () => rmSync(dataDir, { recursive: true, force: true })
server.on('exit', (code) => {
  cleanUp()
  process.exit(code ?? 0)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
