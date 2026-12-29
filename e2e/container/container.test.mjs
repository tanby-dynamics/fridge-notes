// The container seam: the built image under Docker, the way an operator runs it.
// Runs the README's docker-compose example (image and host port swapped for the
// image under test) and a read-only DATA_DIR. Needs Docker with compose v2.
//
//   IMAGE=fridge-notes:local node --test e2e/container/
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const IMAGE = process.env.IMAGE
if (!IMAGE) throw new Error('Set IMAGE to the image under test, e.g. IMAGE=fridge-notes:local')
// Fails fast if the image hasn't been built.
execFileSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore' })
const PORT = Number(process.env.CONTAINER_TEST_PORT ?? 3919)
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const run = `fridge-notes-check-${process.pid}`
// The latest schema version, counted from the real migration list (versions run 1, 2, 3… with no gaps).
const LATEST_SCHEMA = readdirSync(join(root, 'server', 'src', 'db', 'migrations')).filter((f) =>
  /^\d{4}-.+\.ts$/.test(f),
).length

function docker(args, { allowFailure = false } = {}) {
  const res = spawnSync('docker', args, { encoding: 'utf8' })
  if (res.status !== 0 && !allowFailure) {
    throw new Error(`docker ${args.join(' ')} failed (${res.status}):\n${res.stdout}\n${res.stderr}`)
  }
  return res
}

/** A plain grey PNG of the given size, made without sharp so the test doesn't depend on the host's. */
function greyPng(width, height) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(4)
    head.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([head, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 0, 0, 0, 0], 8) // 8-bit greyscale
  const row = Buffer.alloc(1 + width, 0x80)
  row[0] = 0 // no filter
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** The README's compose example, pointed at the image under test. */
function readmeCompose() {
  const readme = readFileSync(join(root, 'README.md'), 'utf8').replace(/\r\n/g, '\n')
  const yaml = readme.match(/```ya?ml\n([\s\S]*?services:[\s\S]*?)```/)?.[1]
  assert.ok(yaml, 'README has a docker-compose example')
  assert.match(yaml, /image: ghcr\.io\/tanby-dynamics\/fridge-notes:\S+/)
  assert.match(yaml, /"3000:3000"/)
  return yaml
    .replace(/image: ghcr\.io\/tanby-dynamics\/fridge-notes:\S+/, `image: ${IMAGE}`)
    .replace('"3000:3000"', `"${PORT}:3000"`)
}

const jsonLines = (text) =>
  text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        assert.fail(`log line is not JSON: ${l}`)
      }
    })

describe('the README docker-compose example', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fridge-notes-compose-'))
  const file = join(dir, 'docker-compose.yml')
  const compose = (...args) => docker(['compose', '-p', run, '-f', file, ...args])
  const containerId = () => compose('ps', '-aq', 'fridge-notes').stdout.trim()

  before(() => {
    const yaml = readmeCompose()
    assert.match(yaml, /init: true/)
    assert.match(yaml, /stop_grace_period: 15s/)
    writeFileSync(file, yaml)
    // --wait returns once the HEALTHCHECK reports healthy, or fails.
    compose('up', '-d', '--wait', '--wait-timeout', '60')
  })

  after(() => {
    docker(['compose', '-p', run, '-f', file, 'down', '-v'], { allowFailure: true })
    rmSync(dir, { recursive: true, force: true })
  })

  it('serves the app, and Docker reports the container healthy', async () => {
    const health = docker(['inspect', '-f', '{{.State.Health.Status}}', containerId()]).stdout.trim()
    assert.equal(health, 'healthy')

    const healthz = await fetch(`http://127.0.0.1:${PORT}/healthz`)
    assert.deepEqual(await healthz.json(), { status: 'ok', schema: LATEST_SCHEMA })
    const page = await fetch(`http://127.0.0.1:${PORT}/`)
    assert.equal(page.status, 200)
    assert.match(await page.text(), /<div id="root">/)
  })

  it('ships the licence of the bundled Fredoka font with the app', async () => {
    const licence = await fetch(`http://127.0.0.1:${PORT}/fonts/Fredoka-OFL.txt`)
    assert.equal(licence.status, 200)
    const text = await licence.text()
    assert.match(text, /The Fredoka Project Authors/)
    assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1/)
  })

  it('runs as uid 1000', () => {
    assert.equal(docker(['exec', containerId(), 'id', '-u']).stdout.trim(), '1000')
  })

  it('logs JSON on stdout, starting with the version, schema, data dir, free disk and upload cap', () => {
    const logs = jsonLines(docker(['logs', containerId()]).stdout)
    const started = logs.find((l) => l.msg === 'fridge-notes started')
    assert.ok(started, 'a startup line')
    assert.equal(typeof started.version, 'string')
    assert.equal(started.schema, LATEST_SCHEMA)
    assert.equal(started.dataDir, '/data')
    assert.ok(started.freeDiskBytes > 0)
    assert.equal(started.maxUploadMb, 1024)
  })

  it('ships backup.js, which writes a copy holding the Notes with docker exec', async () => {
    const created = await fetch(`http://127.0.0.1:${PORT}/api/notes`, { method: 'POST' })
    const { id, revision } = await created.json()
    const saved = await fetch(`http://127.0.0.1:${PORT}/api/notes/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Boiler settings', body: 'winter: 65', baseRevision: revision }),
    })
    assert.equal(saved.status, 200)

    // The README's command, run from the image's working directory.
    const backup = docker(['exec', containerId(), 'node', 'backup.js', '/tmp/nightly.db'])
    assert.match(backup.stdout, /backed up \/data\/fridge-notes\.db to \/tmp\/nightly\.db/)

    const check = docker([
      'exec',
      containerId(),
      'node',
      '-e',
      "const db=new (require('better-sqlite3'))(process.argv[1],{readonly:true});" +
        "console.log(JSON.stringify([db.pragma('integrity_check',{simple:true}),db.prepare('SELECT title FROM notes').pluck().all()]))",
      '/tmp/nightly.db',
    ])
    const [integrity, titles] = JSON.parse(check.stdout)
    assert.equal(integrity, 'ok')
    assert.ok(titles.includes('Boiler settings'), `the copy holds the Note, got ${titles}`)

    const again = docker(['exec', containerId(), 'node', 'backup.js', '/tmp/nightly.db'], { allowFailure: true })
    assert.notEqual(again.status, 0)
    assert.match(again.stderr, /backup failed: .*already exists/)
  })

  it('makes a display variant of a large Image with sharp, on the image’s own platform', async () => {
    const { id: noteId } = await (await fetch(`http://127.0.0.1:${PORT}/api/notes`, { method: 'POST' })).json()
    const form = new FormData()
    form.append('file', new Blob([greyPng(2400, 1200)], { type: 'image/png' }), 'wide.png')

    const res = await fetch(`http://127.0.0.1:${PORT}/api/notes/${noteId}/attachments?kind=image`, {
      method: 'POST',
      body: form,
    })

    assert.equal(res.status, 201)
    const image = await res.json()
    assert.deepEqual([image.width, image.height, image.hasVariant], [2400, 1200, true])
    const display = await fetch(`http://127.0.0.1:${PORT}/api/attachments/${image.id}/display`)
    assert.equal(display.status, 200)
    assert.equal(display.headers.get('content-type'), 'image/webp')
    const bytes = Buffer.from(await display.arrayBuffer())
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP')
  })

  it('exits cleanly within the grace period on docker stop, logging the shutdown', () => {
    const id = containerId()
    const startedAt = Date.now()
    compose('stop')
    const tookMs = Date.now() - startedAt

    assert.ok(tookMs < 15_000, `stopped in ${tookMs} ms`)
    assert.equal(docker(['inspect', '-f', '{{.State.ExitCode}}', id]).stdout.trim(), '0')
    const msgs = jsonLines(docker(['logs', id]).stdout).map((l) => l.msg)
    assert.ok(msgs.includes('shutting down'), 'a shutdown line')
    assert.ok(msgs.includes('shutdown complete'), 'a shutdown complete line')
  })
})

describe('a read-only DATA_DIR', () => {
  const volume = `${run}-ro`
  before(() => docker(['volume', 'create', volume]))
  after(() => docker(['volume', 'rm', '-f', volume], { allowFailure: true }))

  it('makes the container exit non-zero with a clear message', () => {
    const res = docker(['run', '--rm', '-v', `${volume}:/data:ro`, IMAGE], { allowFailure: true })

    assert.notEqual(res.status, 0)
    const fatal = jsonLines(res.stdout).find((l) => l.level === 60)
    assert.ok(fatal, `a fatal log line on stdout, got:\n${res.stdout}${res.stderr}`)
    assert.match(fatal.msg, /DATA_DIR \/data is not writable by uid 1000/)
    assert.match(fatal.msg, /chown 1000:1000/)
  })
})

