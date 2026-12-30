import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'
import { tempDataDir } from './harness.js'

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Starts the real entry point and waits for it to exit. */
function runServer(env: Record<string, string>) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: serverDir,
    env: { ...process.env, DATA_DIR: tempDataDir(), ...env },
    encoding: 'utf8',
    timeout: 20_000,
  })
}

describe('config defaults', () => {
  it('uses the documented defaults when nothing is set', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      host: '0.0.0.0',
      dataDir: '/data',
      maxUploadMb: 1024,
      logLevel: 'info',
      chromiumPath: '/usr/bin/chromium-headless-shell',
      testClock: false,
    })
  })

  it('reads every variable when set', () => {
    expect(
      loadConfig({
        PORT: '8080',
        DATA_DIR: '/srv/notes',
        MAX_UPLOAD_MB: '50',
        LOG_LEVEL: 'debug',
        CHROMIUM_PATH: '/opt/chromium/headless_shell',
        TEST_CLOCK: '1',
      }),
    ).toEqual({
      port: 8080,
      host: '0.0.0.0',
      dataDir: '/srv/notes',
      maxUploadMb: 50,
      logLevel: 'debug',
      chromiumPath: '/opt/chromium/headless_shell',
      testClock: true,
    })
  })
})

describe('invalid config', () => {
  it.each([
    ['PORT', 'abc'],
    ['PORT', '0'],
    ['PORT', '70000'],
    ['PORT', '80.5'],
    ['MAX_UPLOAD_MB', 'lots'],
    ['MAX_UPLOAD_MB', '0'],
    ['MAX_UPLOAD_MB', '-5'],
    ['MAX_UPLOAD_MB', '1.5'],
    ['LOG_LEVEL', 'loud'],
    ['TEST_CLOCK', 'yes'],
  ])('%s=%s is rejected with a message naming it', (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(new RegExp(`^${name} must be .*"${value}"`))
  })

  it.each([
    ['PORT', 'abc'],
    ['MAX_UPLOAD_MB', 'lots'],
  ])('%s=%s makes the server exit non-zero with a clear message', (name, value) => {
    const result = runServer({ [name]: value })

    expect(result.status).not.toBe(0)
    expect(result.status).not.toBeNull()
    // A JSON log line on stdout, like every other log line.
    expect(result.stdout).toContain(`${name} must be a whole number`)
  })
})
