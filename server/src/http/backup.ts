// Downloading a Backup (#54): GET /api/backup streams the zip, named for the
// date the client gives (its own calendar day), or today in UTC.
import { BACKUP_PATH } from '@fridge-notes/shared'
import type { FastifyPluginAsync } from 'fastify'
import { backupFilename } from '../backup/format.js'
import { writeBackup } from '../backup/writer.js'
import { contentDisposition } from './common.js'

export function backupRoutes({ dataDir }: { dataDir: string }): FastifyPluginAsync {
  return async (app) => {
    app.get<{ Querystring: { date?: string } }>(
      BACKUP_PATH,
      {
        schema: {
          querystring: {
            type: 'object',
            properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } },
          },
        },
      },
      async (req, reply) => {
        const date = req.query.date ?? new Date().toISOString().slice(0, 10)
        const zip = writeBackup(dataDir)
        return reply
          .header('content-type', 'application/zip')
          .header('content-disposition', contentDisposition('attachment', backupFilename(date)))
          .header('cache-control', 'no-store')
          .send(zip)
      },
    )
  }
}
