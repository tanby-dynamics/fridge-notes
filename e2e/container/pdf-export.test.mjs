// The export smoke test: a real PDF export inside the built image, printed by
// the image's own Chromium headless shell and fonts. CI runs it on the amd64
// image and, under emulation, on the arm64 one (PLATFORM=linux/arm64).
//
//   IMAGE=fridge-notes:local node --test e2e/container/pdf-export.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { after, before, describe, it } from 'node:test'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

const IMAGE = process.env.IMAGE
if (!IMAGE) throw new Error('Set IMAGE to the image under test, e.g. IMAGE=fridge-notes:local')
execFileSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore' })
const PORT = Number(process.env.CONTAINER_TEST_PORT ?? 3919)
const PLATFORM = process.env.PLATFORM
// Emulated arm64 is many times slower than the real thing.
const TIMEOUT_MS = PLATFORM && !PLATFORM.endsWith('amd64') ? 600_000 : 120_000
const base = `http://127.0.0.1:${PORT}`
const name = `fridge-notes-pdf-${process.pid}`

function docker(args, { allowFailure = false } = {}) {
  const res = spawnSync('docker', args, { encoding: 'utf8' })
  if (res.status !== 0 && !allowFailure) {
    throw new Error(`docker ${args.join(' ')} failed (${res.status}):\n${res.stdout}\n${res.stderr}`)
  }
  return res
}

const logLines = () =>
  docker(['logs', name])
    .stdout.split('\n')
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l))

/** A 2×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC',
  'base64',
)

async function upload(noteId, kind, filename, type, bytes) {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type }), filename)
  const res = await fetch(`${base}/api/notes/${noteId}/attachments?kind=${kind}`, { method: 'POST', body: form })
  assert.equal(res.status, 201)
  return res.json()
}

async function readPdf(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes) })
  const doc = await task.promise
  const texts = []
  const links = []
  let images = 0
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    texts.push((await page.getTextContent()).items.map((i) => i.str ?? '').join(''))
    for (const a of await page.getAnnotations()) if (a.subtype === 'Link' && a.url) links.push(a.url)
    images += (await page.getOperatorList()).fnArray.filter((op) => op === OPS.paintImageXObject).length
  }
  await task.destroy()
  return { text: texts.join('\n'), links, images }
}

describe(`PDF export in ${IMAGE}${PLATFORM ? ` (${PLATFORM})` : ''}`, { timeout: TIMEOUT_MS }, () => {
  before(async () => {
    docker([
      'run',
      '-d',
      '--name',
      name,
      '--init',
      ...(PLATFORM ? ['--platform', PLATFORM] : []),
      '-p',
      `${PORT}:3000`,
      IMAGE,
    ])
    const deadline = Date.now() + TIMEOUT_MS / 2
    while (Date.now() < deadline) {
      if (docker(['inspect', '-f', '{{.State.Health.Status}}', name]).stdout.trim() === 'healthy') return
      await new Promise((r) => setTimeout(r, 1000))
    }
    throw new Error(`the container did not become healthy:\n${docker(['logs', name], { allowFailure: true }).stdout}`)
  })

  after(() => docker(['rm', '-f', name], { allowFailure: true }))

  it('ships Chromium’s headless shell and the fonts', () => {
    const res = docker(['exec', name, 'sh', '-c', 'chromium-headless-shell --version; ls /usr/share/fonts/truetype/noto'])
    assert.match(res.stdout, /Chromium \d+/)
    assert.match(res.stdout, /NotoSans-Regular\.ttf/)
    assert.match(res.stdout, /NotoColorEmoji\.ttf/)
  })

  it('exports a Note as a PDF with its text, Links, File pill and Image', async () => {
    // Uploads don't move the revision on.
    const { id, revision } = await (await fetch(`${base}/api/notes`, { method: 'POST' })).json()
    const file = await upload(id, 'file', 'boiler-manual.pdf', 'application/pdf', Buffer.alloc(2048, 1))
    const image = await upload(id, 'image', 'dial.png', 'image/png', PNG)
    const saved = await fetch(`${base}/api/notes/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Boiler: settings',
        body: `Café crème, winter 65° https://example.com/boiler and [[attachment:${file.id}]]\n[[attachment:${image.id}]]`,
        baseRevision: revision,
      }),
    })
    assert.equal(saved.status, 200)

    const res = await fetch(`${base}/api/notes/${id}/pdf?tz=Australia%2FSydney`)

    // On failure, show the server's logged error: the 500 page says only that it failed.
    const failed = res.status === 200 ? undefined : logLines().find((l) => l.msg === 'pdf export failed')
    assert.equal(res.status, 200, JSON.stringify(failed?.err ?? (await res.clone().text()), null, 2))
    assert.equal(res.headers.get('content-type'), 'application/pdf')
    assert.match(res.headers.get('content-disposition'), /^inline; filename="Boiler_ settings\.pdf"/)
    const pdf = await readPdf(Buffer.from(await res.arrayBuffer()))
    assert.match(pdf.text, /Boiler: settings/)
    assert.match(pdf.text, /Café crème, winter 65°/)
    assert.match(pdf.text, /boiler-manual\.pdf/)
    assert.ok(pdf.links.includes('https://example.com/boiler'), `links: ${pdf.links}`)
    assert.ok(pdf.links.includes(`${base}/api/attachments/${file.id}`), `links: ${pdf.links}`)
    assert.equal(pdf.images, 1)
    assert.ok(logLines().some((l) => l.msg === 'pdf exported'))
  })

  it('closes Chromium on docker stop, before shutdown completes', () => {
    docker(['stop', name])

    assert.equal(docker(['inspect', '-f', '{{.State.ExitCode}}', name]).stdout.trim(), '0')
    const msgs = logLines().map((l) => l.msg)
    const closed = msgs.indexOf('pdf browser closed')
    assert.ok(closed >= 0, `a "pdf browser closed" line in ${msgs}`)
    assert.ok(closed < msgs.indexOf('shutdown complete'))
  })
})
