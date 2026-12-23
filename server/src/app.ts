// Builds the whole app: opens and migrates the database, then registers the
// HTTP API. Tests drive the returned instance with `inject`; main.ts listens.
import Fastify, { LogController } from 'fastify'
import { readFileSync, statfsSync } from 'node:fs'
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
  /** Where JSON log lines go. Stdout by default. */
  logStream?: { write(line: string): void }
}

/** server/package.json, from either server/src or server/dist. The image stamps its release version there. */
export const VERSION: string = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version

export async function buildApp(
  config: Config,
  { webRoot = DEFAULT_WEB_ROOT, migrations = allMigrations, logStream }: BuildOptions = {},
) {
  const app = Fastify({
    logger: { level: config.logLevel, ...(logStream && { stream: logStream }) },
    // Fastify's own request logging is two lines per request; we write one.
    logController: new LogController({ disableRequestLogging: true }),
  })
  app.addHook('onResponse', async (req, reply) => {
    req.log.info(
      {
        method: req.method,
        url: req.url,
        statusCode: reply.statusCode,
        responseTime: Math.round(reply.elapsedTime),
      },
      'request',
    )
  })

  // Throws (and leaves the database as it was) when the upgrade can't be done
  // safely; main.ts turns that into a non-zero exit.
  const { db, schema } = openUpgradedDatabase(config.dataDir, migrations, app.log)
  app.addHook('onClose', async () => db.close())

  const notes = createNotesStore(db)

  await app.register(healthRoutes(db))
  await app.register(notesRoutes(notes))
  await app.register(webRoutes(webRoot))

  const disk = statfsSync(config.dataDir)
  app.log.info(
    {
      version: VERSION,
      schema,
      dataDir: config.dataDir,
      freeDiskBytes: disk.bavail * disk.bsize,
      maxUploadMb: config.maxUploadMb,
    },
    'fridge-notes started',
  )

  return app
}
