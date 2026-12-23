#!/usr/bin/env node
// Stands in for node-gyp during npm installs. The server depends on this
// package (file:, installed as a copy because of install-links in .npmrc), so
// its `node-gyp` bin is in node_modules/.bin, which npm puts on PATH ahead of
// its own node-gyp when it runs a dependency's install script. It can't be a
// workspace: npm links workspace bins only after dependencies' scripts run.
//
// better-sqlite3 13 ships prebuilt binaries for every platform we run on
// (prebuilds/<platform>-<arch>.node) and sets "gypfile": false so npm won't
// compile it. But npm ci builds its install plan from package-lock.json, which
// doesn't record "gypfile", so it sees binding.gyp and runs `node-gyp rebuild`
// anyway, which needs a C++ toolchain.
//
// This skips `node-gyp rebuild` only when the package being installed already
// ships a prebuilt binary for this platform, and hands everything else to the
// real node-gyp that comes with npm.
const { existsSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { spawnSync } = require('node:child_process')

function isMusl() {
  if (process.platform !== 'linux') return false
  const report = process.report?.getReport?.()
  return !report?.header?.glibcVersionRuntime
}

function prebuiltBinary(packageDir) {
  const platform = isMusl() ? 'linuxmusl' : process.platform
  const file = join(packageDir, 'prebuilds', `${platform}-${process.arch}.node`)
  return existsSync(file) ? file : undefined
}

const args = process.argv.slice(2)
const packageDir = process.cwd()
const prebuilt = args[0] === 'rebuild' && prebuiltBinary(packageDir)

if (prebuilt) {
  console.log(`node-gyp-prebuilt: using ${prebuilt}, skipping node-gyp rebuild`)
  process.exit(0)
}

// Anything else goes to npm's own node-gyp, as if this shim weren't here.
const npmDir = process.env.npm_execpath ? dirname(process.env.npm_execpath) : process.cwd()
const realNodeGyp = require.resolve('node-gyp/bin/node-gyp.js', { paths: [npmDir] })
const result = spawnSync(process.execPath, [realNodeGyp, ...args], { stdio: 'inherit' })
process.exit(result.status ?? 1)
