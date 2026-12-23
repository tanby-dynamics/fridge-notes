// Builds the whole app: opens and migrates the database, then registers the
// HTTP API. Tests drive the returned instance with `inject`; main.ts listens.
import Fastify from 'fastify'
import type { Config } from './config.js'
import type { Migration } from './db/migrator.js'
import { migrations as allMigrations } from './db/migrations/index.js'
import { openUpgradedDatabase } from './db/upgrade.js'
import { healthRoutes } from './http/health.js'
import { notesRoutes } from './http/notes.js'
import { DEFAULT_WEB_ROOT, webRoutes } from './http/web.js'
import { createNotesStore } from './notes/store.js'

export interface BuildOptions {
  /** The built web package to serve. Skipped when it hasn't been built. */
  webRoot?: string
  /** The migration list. Only tests replace it, to inject faults. */
  migrations?: readonly Migration[]
}

export async function buildApp(
  config: Config,
  { webRoot = DEFAULT_WEB_ROOT, migrations = allMigrations }: BuildOptions = {},
) {
  const app = Fastify({ logger: { level: config.logLevel } })

  // Throws (and leaves the database as it was) when the upgrade can't be done
  // safely; main.ts turns that into a non-zero exit.
  const { db, schema } = openUpgradedDatabase(config.dataDir, migrations, app.log)
  app.addHook('onClose', async () => db.close())
  app.log.info({ schema, dataDir: config.dataDir }, 'database ready')

  const notes = createNotesStore(db)

  await app.register(healthRoutes(db))
  await app.register(notesRoutes(notes))
  await app.register(webRoutes(webRoot))

  return app
}
