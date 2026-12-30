// Builds the whole app: opens and migrates the database, then registers the
// HTTP API. Tests drive the returned instance with `inject`; main.ts listens.
import Fastify, { LogController } from 'fastify'
import { readFileSync, statfsSync } from 'node:fs'
import { createMovableClock } from './clock.js'
import type { Config } from './config.js'
import type { Db } from './db/database.js'
import type { Migration } from './db/migrator.js'
import { migrations as allMigrations } from './db/migrations/index.js'
import { openUpgradedDatabase } from './db/upgrade.js'
import { createAttachmentStore } from './attachments/store.js'
import { diskFullAware } from './http/errors.js'
import { attachmentRoutes } from './http/attachments.js'
import { backupRoutes } from './http/backup.js'
import { healthRoutes } from './http/health.js'
import { notesRoutes } from './http/notes.js'
import { pdfRoutes } from './http/pdf.js'
import { restoreRoutes } from './http/restore.js'
import { TEST_CLOCK_PATH, testClockRoutes } from './http/test-clock.js'
import { DEFAULT_WEB_ROOT, webRoutes } from './http/web.js'
import { createNotesStore } from './notes/store.js'
import { createPdfExporter, type Timers } from './pdf/exporter.js'
import { loadPrinter } from './pdf/printer.js'
import { createSearchIndex } from './search/index.js'

export interface BuildOptions {
  /** The built web package to serve. Skipped when it hasn't been built. */
  webRoot?: string
  /** The migration list. Only tests replace it, to inject faults. */
  migrations?: readonly Migration[]
  /** Fault injection for tests: runs on the database connection once it's migrated. */
  configureDatabase?: (db: Db) => void
  /** Where JSON log lines go. Stdout by default. */
  logStream?: { write(line: string): void }
  /** The PDF exporter's timers. Only tests replace them, to move its idle timeout on by hand. */
  pdfTimers?: Timers
}

/** server/package.json, from either server/src or server/dist. The image stamps its release version there. */
export const VERSION: string = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version

export async function buildApp(
  config: Config,
  { webRoot = DEFAULT_WEB_ROOT, migrations = allMigrations, configureDatabase, logStream, pdfTimers }: BuildOptions = {},
) {
  const app = Fastify({
    logger: { level: config.logLevel, ...(logStream && { stream: logStream }) },
    // Fastify's own request logging is two lines per request; we write one.
    logController: new LogController({ disableRequestLogging: true }),
    // No request timeout: a 1 GB upload over a slow link takes as long as it takes.
    requestTimeout: 0,
  })
  app.setErrorHandler(diskFullAware)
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
  const exporter = createPdfExporter({ executablePath: config.chromiumPath, log: app.log, timers: pdfTimers })
  // After requests have drained (closeGracefully): Chromium first, then the database.
  app.addHook('onClose', async () => {
    await exporter.close()
    db.close()
  })
  configureDatabase?.(db)

  // Saves and completed uploads both rewrite a Note's search row.
  const searchIndex = createSearchIndex(db)
  // The test clock (TEST_CLOCK) runs with the real one, until a test moves it on.
  const clock = config.testClock ? createMovableClock() : undefined
  const notes = createNotesStore(db, { searchIndex, now: clock?.now })
  const attachments = createAttachmentStore(db, { log: app.log, searchIndex })
  // Abandoned uploads are cleared at startup and every 15 minutes after.
  const stopSweeping = attachments.startSweeping()
  app.addHook('onClose', async () => stopSweeping())
  // Every Note's older Versions are thinned at startup and every hour after.
  const stopThinning = notes.startThinning()
  app.addHook('onClose', async () => stopThinning())

  await app.register(healthRoutes(db))
  await app.register(notesRoutes(notes, attachments))
  await app.register(pdfRoutes(notes, attachments, exporter, loadPrinter()))
  await app.register(attachmentRoutes(attachments, { maxUploadMb: config.maxUploadMb }))
  await app.register(backupRoutes({ dataDir: config.dataDir }))
  await app.register(restoreRoutes({ dataDir: config.dataDir, db, notes, attachments }))
  if (clock) {
    // Never meant for a real server: anyone who can reach it could move its clock.
    app.log.warn(
      `TEST_CLOCK is on: anyone can move the server's clock through POST ${TEST_CLOCK_PATH}. It's for tests only; unset it in production.`,
    )
    await app.register(testClockRoutes(clock))
  }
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
