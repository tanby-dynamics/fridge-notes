// Starts the built server (server/dist) on a fresh temp DATA_DIR, removed on exit.
// The image has Debian's Chromium for PDF exports; here they use Playwright's.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = mkdtempSync(join(tmpdir(), 'fridge-notes-e2e-'))

const server = spawn(process.execPath, [join(root, 'server', 'dist', 'main.js')], {
  env: {
    ...process.env,
    DATA_DIR: dataDir,
    LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
    // PDF exports print with Playwright's own Chromium, unless told otherwise.
    CHROMIUM_PATH: process.env.CHROMIUM_PATH ?? chromium.executablePath(),
    // Tests move the server's clock on, to try rules that wait minutes or days.
    TEST_CLOCK: '1',
  },
  stdio: 'inherit',
})

const cleanUp = () => rmSync(dataDir, { recursive: true, force: true })
server.on('exit', (code) => {
  cleanUp()
  process.exit(code ?? 0)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
