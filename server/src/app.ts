// Builds the whole app: opens and migrates the database, then registers the
// HTTP API. Tests drive the returned instance with `inject`; main.ts listens.
import Fastify from 'fastify'
import type { Config } from './config.js'
import { openDatabase } from './db/database.js'
import { migrate } from './db/migrator.js'
import { migrations } from './db/migrations/index.js'
import { healthRoutes } from './http/health.js'
import { notesRoutes } from './http/notes.js'
import { DEFAULT_WEB_ROOT, webRoutes } from './http/web.js'
import { createNotesStore } from './notes/store.js'

export interface BuildOptions {
  /** The built web package to serve. Skipped when it hasn't been built. */
  webRoot?: string
}

export async function buildApp(config: Config, { webRoot = DEFAULT_WEB_ROOT }: BuildOptions = {}) {
  const app = Fastify({ logger: { level: config.logLevel } })

  const db = openDatabase(config.dataDir)
  app.addHook('onClose', async () => db.close())
  const schema = migrate(db, migrations)
  app.log.info({ schema, dataDir: config.dataDir }, 'database ready')

  const notes = createNotesStore(db)

  await app.register(healthRoutes(db))
  await app.register(notesRoutes(notes))
  await app.register(webRoutes(webRoot))

  return app
}
