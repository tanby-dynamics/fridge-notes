// Serves the built web package, so the app is one process. Unknown non-API
// GETs get index.html, so the client owns its own routes.
import fastifyStatic from '@fastify/static'
import type { FastifyPluginAsync } from 'fastify'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** web/dist, from either server/src or server/dist. */
export const DEFAULT_WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web', 'dist')

export function webRoutes(root: string): FastifyPluginAsync {
  return async (app) => {
    if (!existsSync(join(root, 'index.html'))) {
      app.log.warn({ root }, 'no built web app found; serving the API only')
      return
    }
    await app.register(fastifyStatic, { root, wildcard: false })
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0]!
      if (req.method !== 'GET' || path.startsWith('/api/') || path === '/healthz') {
        return reply.code(404).send({ error: 'not found' })
      }
      return reply.sendFile('index.html')
    })
  }
}
