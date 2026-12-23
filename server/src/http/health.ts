import type { FastifyPluginAsync } from 'fastify'
import type { Db } from '../db/database.js'
import { schemaVersion } from '../db/migrator.js'

export function healthRoutes(db: Db): FastifyPluginAsync {
  return async (app) => {
    app.get('/healthz', async () => {
      db.prepare('SELECT 1').get()
      return { status: 'ok', schema: schemaVersion(db) }
    })
  }
}
