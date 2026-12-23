// Graceful shutdown, against a really listening app: main.ts calls
// closeGracefully on SIGTERM. The slow routes stand in for a long save.
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { closeGracefully } from '../src/shutdown.js'
import { startApp } from './harness.js'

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
