// Runs the server in watch mode with PDF exports printing on Playwright's
// Chromium, since the image's /usr/bin/chromium-headless-shell isn't here.
// CHROMIUM_PATH, when set, wins.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { chromium } from '@playwright/test'

/**
 * Playwright's headless shell, the closest match to the image's: Playwright
 * only reports its full Chromium (…/chromium-<rev>/…), and installs the shell
 * beside it as …/chromium_headless_shell-<rev>/chrome-headless-shell-<platform>/.
 */
function headlessShellBeside(chromiumPath) {
  const parts = chromiumPath.split(sep)
  const at = parts.findIndex((part) => /^chromium-\d+$/.test(part))
  if (at === -1) return undefined
  const shellDir = join(parts.slice(0, at).join(sep), parts[at].replace('chromium-', 'chromium_headless_shell-'))
  if (!existsSync(shellDir)) return undefined
  const exe = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell'
  return readdirSync(shellDir)
    .filter((entry) => entry.startsWith('chrome-headless-shell-'))
    .map((entry) => join(shellDir, entry, exe))
    .find(existsSync)
}

function findChromium() {
  if (process.env.CHROMIUM_PATH?.trim()) return process.env.CHROMIUM_PATH
  const full = chromium.executablePath()
  const shell = headlessShellBeside(full)
  if (shell) return shell
  if (existsSync(full)) return full
  console.warn(`dev-server: no Playwright Chromium found, so PDF exports will fail. Run: npx -w e2e playwright install chromium`)
  return undefined
}

const chromiumPath = findChromium()
if (chromiumPath) console.log(`dev-server: PDF exports print with ${chromiumPath}`)

// Under `npm run dev`, stdin is a pipe from concurrently. On Windows the server
// hangs at startup if it shares that pipe with tsx watch, so only pass on a terminal.
const stdin = process.stdin.isTTY ? 'inherit' : 'ignore'

const server = spawn('npm run dev -w server', {
  shell: true,
  stdio: [stdin, 'inherit', 'inherit'],
  env: chromiumPath ? { ...process.env, CHROMIUM_PATH: chromiumPath } : process.env,
})
server.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
