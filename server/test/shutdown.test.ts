// Graceful shutdown, against a really listening app: main.ts calls
// closeGracefully on SIGTERM. The slow routes stand in for a long save.
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { closeGracefully } from '../src/shutdown.js'
import { startApp } from './harness.js'
import { chromiumPath, NO_CHROMIUM } from './pdf-support.js'

async function listeningApp(slowRoute: (release: Promise<void>) => Promise<unknown>) {
  const started = await startApp({ env: { LOG_LEVEL: 'info' } })
  let release!: () => void
  const released = new Promise<void>((r) => (release = r))
  started.app.get('/test/slow', () => slowRoute(released))
  await started.app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = started.app.server.address() as { port: number }
  return { ...started, url: `http://127.0.0.1:${port}`, release }
}

describe('closeGracefully', () => {
  it('lets an in-flight request finish, then stops and logs the shutdown', async () => {
    const { app, url, release, logs } = await listeningApp(async (released) => {
      await released
      return { done: true }
    })
    const inFlight = fetch(`${url}/test/slow`)
    await sleep(100)

    const closing = closeGracefully(app, { graceMs: 5000 })
    await sleep(100)
    release()

    const res = await inFlight
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ done: true })
    const releasedAt = Date.now()
    await closing
    // Done as soon as the request is, not at the grace deadline.
    expect(Date.now() - releasedAt).toBeLessThan(1000)
    await expect(fetch(`${url}/healthz`)).rejects.toThrow()
    expect(logs.map((l) => l.msg)).toEqual(expect.arrayContaining(['shutting down', 'shutdown complete']))
  })

  it.skipIf(!chromiumPath)(`closes the PDF browser (${chromiumPath ? 'with Chromium' : NO_CHROMIUM})`, async () => {
    const { app, logs } = await startApp({ env: { CHROMIUM_PATH: chromiumPath!, LOG_LEVEL: 'info' } })
    const { id } = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()
    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}/pdf?tz=UTC` })).statusCode).toBe(200)
    const pid = Number(logs.find((l) => l.msg === 'pdf browser started')!.pid)

    await closeGracefully(app, { graceMs: 5000 })

    const msgs = logs.map((l) => l.msg)
    expect(logs.find((l) => l.msg === 'pdf browser closed')).toMatchObject({ reason: 'shutdown', pid })
    expect(msgs.indexOf('pdf browser closed')).toBeLessThan(msgs.indexOf('shutdown complete'))
    expect(() => process.kill(pid, 0)).toThrow()
  })

  it('gives up on requests still running after the grace period', async () => {
    const { app, url } = await listeningApp(() => new Promise(() => {}))
    const stuck = fetch(`${url}/test/slow`).catch((err: unknown) => err)
    await sleep(100)

    const startedAt = Date.now()
    await closeGracefully(app, { graceMs: 300 })

    expect(Date.now() - startedAt).toBeLessThan(2000)
    expect(await stuck).toBeInstanceOf(Error)
  })
})
