// Builds the whole app: opens and migrates the database, then registers the
// HTTP API. Tests drive the returned instance with `inject`; main.ts listens.
import Fastify from 'fastify'
import type { Config } from './config.js'
import { openDatabase } from './db/database.js'
import { migrate } from './db/migrator.js'
import { migrations } from './db/migrations/index.js'
import { healthRoutes } from './http/health.js'
import { notesRoutes } from './http/notes.js'
import { createNotesStore } from './notes/store.js'

export async function buildApp(config: Config) {
  const app = Fastify({ logger: { level: config.logLevel } })

  const db = openDatabase(config.dataDir)
  app.addHook('onClose', async () => db.close())
  const schema = migrate(db, migrations)
  app.log.info({ schema, dataDir: config.dataDir }, 'database ready')

  const notes = createNotesStore(db)

  await app.register(healthRoutes(db))
  await app.register(notesRoutes(notes))

  return app
}
