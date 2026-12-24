// Starts the website image and checks it: healthy, / is the page with its
// headers, and every local file the page refers to is served.
//   IMAGE=fridge-notes-site:local node site/smoke-test.mjs
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const image = process.env.IMAGE ?? 'fridge-notes-site:local'
const port = process.env.SITE_PORT ?? '18080'
const name = `fridge-notes-site-smoke-${process.pid}`
const base = `http://127.0.0.1:${port}`
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()

docker('run', '-d', '--name', name, '--read-only', '--tmpfs', '/tmp', '-p', `${port}:8080`, image)
try {
  let status = ''
  for (let i = 0; i < 60 && status !== 'healthy'; i++) {
    status = docker('inspect', '-f', '{{.State.Health.Status}}', name)
    if (status !== 'healthy') await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  assert.equal(status, 'healthy', 'the container did not become healthy')

  const page = await fetch(`${base}/`)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /^text\/html/)
  assert.equal(page.headers.get('cache-control'), 'no-cache')
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/)
  const html = await page.text()
  assert.match(html, /An easy way to share notes on your homelab/)
  assert.match(html, /href="https:\/\/tanbydynamics\.co"/)

  // Every local src, srcset and href, plus the licence of the bundled font.
  const paths = new Set(['/fonts/Fredoka-OFL.txt'])
  for (const [, url] of html.matchAll(/(?:src|srcset|href)="(\/[^"#]*)"/g)) if (url !== '/') paths.add(url)
  for (const path of paths) {
    const res = await fetch(base + path)
    assert.equal(res.status, 200, `${path} answered ${res.status}`)
    assert.equal(res.headers.get('cache-control'), 'public, max-age=3600', `${path} cache-control`)
  }
  assert.equal((await fetch(`${base}/no-such-file`)).status, 404)
  console.log(`ok: / and ${paths.size} files`)
} catch (err) {
  console.error(docker('logs', name))
  throw err
} finally {
  docker('rm', '-f', name)
}
