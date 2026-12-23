// Graceful shutdown: stop accepting connections, let in-flight requests finish
// for up to `graceMs`, then cut what's left. Fastify runs the onClose hooks
// only once the HTTP server has closed: app.ts's closes the PDF browser
// (Chromium) after any export in progress, and then the database.
import type { FastifyInstance } from 'fastify'

/** How long SIGTERM waits for in-flight requests. Compose's stop_grace_period is 15 s. */
export const SHUTDOWN_GRACE_MS = 10_000

export async function closeGracefully(
  app: FastifyInstance,
  { graceMs = SHUTDOWN_GRACE_MS }: { graceMs?: number } = {},
): Promise<void> {
  app.log.info({ graceMs }, 'shutting down')
  const startedAt = Date.now()
  // server.close() closes only the connections idle at that moment. A
  // keep-alive connection whose request finishes later would hold the close
  // open until the deadline, so keep closing idle ones while draining.
  const drain = setInterval(() => app.server.closeIdleConnections(), 50)
  const cutOff = setTimeout(() => {
    app.log.warn({ graceMs }, 'requests still running after the grace period; closing their connections')
    app.server.closeAllConnections()
  }, graceMs)
  try {
    await app.close()
  } finally {
    clearInterval(drain)
    clearTimeout(cutOff)
  }
  app.log.info({ tookMs: Date.now() - startedAt }, 'shutdown complete')
}
