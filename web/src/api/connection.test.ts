import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createConnection } from './connection'

/** A fake server: what each path answers, changeable mid-test. */
function fakeServer() {
  let down = false
  const calls: string[] = []
  const fetch = vi.fn(async (input: string) => {
    calls.push(input)
    if (down) return new Response('Bad Gateway', { status: 502 })
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  })
  return {
    fetch,
    calls,
    stop: () => (down = true),
    start: () => (down = false),
  }
}

describe('connection', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is up until a request gets a 502', async () => {
    const server = fakeServer()
    const connection = createConnection({ fetch: server.fetch, pollMs: 1000 })
    expect(connection.up).toBe(true)

    server.stop()
    await connection.fetch('/api/notes/1', { method: 'PUT' })
    expect(connection.up).toBe(false)
    connection.dispose()
  })

  it('polls /healthz while down, and is up once it answers', async () => {
    const server = fakeServer()
    const connection = createConnection({ fetch: server.fetch, pollMs: 1000 })
    const changes: boolean[] = []
    connection.subscribe(() => changes.push(connection.up))

    server.stop()
    await connection.fetch('/api/notes/1', { method: 'PUT' })
    await vi.advanceTimersByTimeAsync(3000)
    expect(server.calls.filter((c) => c === '/healthz')).toHaveLength(3)
    expect(connection.up).toBe(false)

    server.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(connection.up).toBe(true)
    expect(changes).toEqual([false, true])

    // Up again: polling stops.
    const polls = server.calls.length
    await vi.advanceTimersByTimeAsync(5000)
    expect(server.calls).toHaveLength(polls)
    connection.dispose()
  })

  it('treats a network error as down', async () => {
    const connection = createConnection({
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      pollMs: 1000,
    })
    await expect(connection.fetch('/api/notes', { method: 'POST' })).rejects.toThrow('Failed to fetch')
    expect(connection.up).toBe(false)
    connection.dispose()
  })

  it('retries a GET once the server is back, instead of failing it', async () => {
    const server = fakeServer()
    const connection = createConnection({ fetch: server.fetch, pollMs: 1000 })
    server.stop()

    let settled = false
    const got = connection.fetch('/api/notes/latest').then((res) => {
      settled = true
      return res
    })
    await vi.advanceTimersByTimeAsync(5000)
    expect(settled).toBe(false)

    server.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect((await got).status).toBe(200)
    expect(server.calls.filter((c) => c === '/api/notes/latest')).toHaveLength(2)
    connection.dispose()
  })

  it('returns a failed write as it is, for its caller to retry', async () => {
    const server = fakeServer()
    const connection = createConnection({ fetch: server.fetch, pollMs: 1000 })
    server.stop()
    const res = await connection.fetch('/api/notes/1', { method: 'PUT' })
    expect(res.status).toBe(502)
    connection.dispose()
  })

  it('takes reports of requests made some other way', () => {
    const connection = createConnection({ fetch: fakeServer().fetch, pollMs: 1000 })
    connection.report(504)
    expect(connection.up).toBe(false)
    connection.report(201)
    expect(connection.up).toBe(true)
    connection.dispose()
  })
})
