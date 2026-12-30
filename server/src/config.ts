// Config: parses and validates the environment. Invalid values throw a
// ConfigError naming the variable, and main.ts turns that into a non-zero exit.

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

export interface Config {
  /** Always listens on 0.0.0.0. */
  port: number
  host: '0.0.0.0'
  dataDir: string
  maxUploadMb: number
  logLevel: LogLevel
  /**
   * The Chromium that prints PDF exports: Debian's headless shell in the image.
   * CHROMIUM_PATH, a development and test setting only, points it elsewhere.
   */
  chromiumPath: string
  /**
   * Serves the test clock, which moves the server's clock on by hand.
   * TEST_CLOCK, a development and test setting only, turns it on.
   */
  testClock: boolean
}

/** Where the image's chromium-headless-shell package installs it. */
export const DEFAULT_CHROMIUM_PATH = '/usr/bin/chromium-headless-shell'

export class ConfigError extends Error {
  override name = 'ConfigError'
}

type Env = Record<string, string | undefined>

export function loadConfig(env: Env = process.env): Config {
  return {
    port: wholeNumber(env, 'PORT', 3000, { min: 1, max: 65535 }),
    host: '0.0.0.0',
    dataDir: nonEmpty(env, 'DATA_DIR', '/data'),
    maxUploadMb: wholeNumber(env, 'MAX_UPLOAD_MB', 1024, { min: 1 }),
    logLevel: oneOf(env, 'LOG_LEVEL', 'info', LOG_LEVELS),
    // Not for operators: lets tests and development point exports at another Chromium.
    chromiumPath: nonEmpty(env, 'CHROMIUM_PATH', DEFAULT_CHROMIUM_PATH),
    // Not for operators: lets tests try rules that wait minutes or days.
    testClock: flag(env, 'TEST_CLOCK'),
  }
}

function raw(env: Env, name: string): string | undefined {
  const value = env[name]?.trim()
  return value === '' ? undefined : value
}

function wholeNumber(
  env: Env,
  name: string,
  fallback: number,
  { min, max = Number.MAX_SAFE_INTEGER }: { min: number; max?: number },
): number {
  const value = raw(env, name)
  if (value === undefined) return fallback
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `${min} or more` : `from ${min} to ${max}`
    throw new ConfigError(`${name} must be a whole number ${range}, got "${env[name]}"`)
  }
  return Number(value)
}

/** On for 1 or true, off for 0, false or nothing. */
function flag(env: Env, name: string): boolean {
  const value = raw(env, name)?.toLowerCase()
  if (value === undefined || value === '0' || value === 'false') return false
  if (value === '1' || value === 'true') return true
  throw new ConfigError(`${name} must be 1, 0, true or false, got "${env[name]}"`)
}

function nonEmpty(env: Env, name: string, fallback: string): string {
  return raw(env, name) ?? fallback
}

function oneOf<T extends string>(env: Env, name: string, fallback: T, allowed: readonly T[]): T {
  const value = raw(env, name)?.toLowerCase()
  if (value === undefined) return fallback
  if (!(allowed as readonly string[]).includes(value)) {
    throw new ConfigError(`${name} must be one of ${allowed.join(', ')}, got "${env[name]}"`)
  }
  return value as T
}
