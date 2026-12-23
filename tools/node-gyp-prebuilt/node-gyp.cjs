#!/usr/bin/env node
// Stands in for node-gyp during npm installs. The root package depends on this
// one (a dev dependency, file:, installed as a copy because of install-links
// in .npmrc), so its `node-gyp` bin is in node_modules/.bin, which npm puts on
// PATH ahead of its own node-gyp when it runs a dependency's install script.
// It can't be a workspace: npm links workspace bins only after dependencies'
// scripts run. It's needed only to install, so the image's runtime stage
// (npm ci --omit=dev) never has it.
//
// better-sqlite3 13 ships prebuilt binaries for every platform we run on
// (prebuilds/<platform>-<arch>.node) and sets "gypfile": false so npm won't
// compile it. But npm ci builds its install plan from package-lock.json, which
// doesn't record "gypfile", so it sees binding.gyp and runs `node-gyp rebuild`
// anyway, which needs a C++ toolchain.
//
// This skips `node-gyp rebuild` only for better-sqlite3, and only when it
// ships a prebuilt binary for this platform. Everything else goes to the real
// node-gyp that comes with npm.
const { existsSync, readFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { spawnSync } = require('node:child_process')

/** The only package whose rebuild this skips. */
const PREBUILT_PACKAGE = 'better-sqlite3'

function isMusl() {
  if (process.platform !== 'linux') return false
  const report = process.report?.getReport?.()
  return !report?.header?.glibcVersionRuntime
}

function packageName(packageDir) {
  try {
    return JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')).name
  } catch {
    return undefined
  }
}

function prebuiltBinary(packageDir) {
  const platform = isMusl() ? 'linuxmusl' : process.platform
  const file = join(packageDir, 'prebuilds', `${platform}-${process.arch}.node`)
  return existsSync(file) ? file : undefined
}

const args = process.argv.slice(2)
const packageDir = process.cwd()
const prebuilt = args[0] === 'rebuild' && packageName(packageDir) === PREBUILT_PACKAGE && prebuiltBinary(packageDir)

if (prebuilt) {
  console.log(`node-gyp-prebuilt: using ${prebuilt}, skipping node-gyp rebuild`)
  process.exit(0)
}

// Anything else goes to npm's own node-gyp, as if this shim weren't here.
// npm sets npm_execpath for the scripts it runs; without it there's no way to
// find npm's node-gyp.
if (!process.env.npm_execpath) {
  console.error(
    `node-gyp-prebuilt: can't run node-gyp ${args.join(' ')} for ${packageDir}: npm_execpath isn't set, so npm's own ` +
      'node-gyp can\'t be found. This stand-in only works inside an npm install; run npm from the repo root.',
  )
  process.exit(1)
}
const realNodeGyp = require.resolve('node-gyp/bin/node-gyp.js', { paths: [dirname(process.env.npm_execpath)] })
const result = spawnSync(process.execPath, [realNodeGyp, ...args], { stdio: 'inherit' })
process.exit(result.status ?? 1)
