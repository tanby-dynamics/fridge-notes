// Restoring a Backup (#55): POST /api/restore?mode=… takes the zip as the raw
// request body (application/zip, so the browser can report how much is sent)
// and answers with how many Notes were added, replaced and skipped.
//
// The body streams to a temporary file in the data directory, because the zip
// is read by its central directory at the end. MAX_UPLOAD_MB doesn't apply: a
// Backup is every Attachment at once. The file is always deleted afterwards,
// and one a crash left behind is deleted at the next start.
import { RESTORE_MODES, RESTORE_PATH, type RestoreMode, type RestoreSummary } from '@fridge-notes/shared'
import type { FastifyPluginAsync } from 'fastify'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { restoreBackup, type RestoreDeps } from '../backup/restore.js'

/** The temporary file a Backup being restored goes to: never a name the database, its copies or the write probe use. */
const tempFile = (dataDir: string) => join(dataDir, `restore-${randomUUID()}.zip.tmp`)
const TEMP_FILE = /^restore-[0-9a-f-]+\.zip\.tmp$/

/**
 * Deletes the temporary files of Restores a crash cut short. Called before
 * the route is registered, so no Restore of this process holds one yet.
 */
async function removeStaleTempFiles(dataDir: string): Promise<string[]> {
  const stale = (await readdir(dataDir)).filter((name) => TEMP_FILE.test(name))
  await Promise.all(stale.map((name) => rm(join(dataDir, name), { force: true })))
  return stale
}

export function restoreRoutes({ dataDir, ...deps }: RestoreDeps & { dataDir: string }): FastifyPluginAsync {
  return async (app) => {
    const stale = await removeStaleTempFiles(dataDir)
    if (stale.length > 0) app.log.info({ files: stale }, 'deleted temporary files of interrupted restores')

    // Left unread here: the handler streams it to disk.
    app.addContentTypeParser('application/zip', (_req, _payload, done) => done(null))

    app.post<{ Querystring: { mode: RestoreMode } }>(
      RESTORE_PATH,
      {
        schema: {
          querystring: {
            type: 'object',
            required: ['mode'],
            properties: { mode: { type: 'string', enum: [...RESTORE_MODES] } },
          },
        },
      },
      async (req): Promise<RestoreSummary> => {
        const path = tempFile(dataDir)
        try {
          await pipeline(req.raw, createWriteStream(path))
          const summary = await restoreBackup(deps, path, req.query.mode)
          req.log.info({ mode: req.query.mode, ...summary }, 'restored a backup')
          return summary
        } finally {
          await rm(path, { force: true })
        }
      },
    )
  }
}
