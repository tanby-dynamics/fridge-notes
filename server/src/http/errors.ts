// The app's error handler. Any request that runs out of disk gets 507, so the
// client can say "Not enough space on the server" rather than "something broke".
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify'
import { isDiskFull } from '../db/database.js'

export const DISK_FULL_MESSAGE = 'Not enough space on the server'

export function diskFullAware(err: FastifyError, req: FastifyRequest, reply: FastifyReply) {
  // SQLite's full disk, or the filesystem's (a Restore's temporary file).
  if (isDiskFull(err) || err.code === 'ENOSPC') {
    req.log.warn({ url: req.url }, 'the disk is full')
    return reply.code(507).send({ error: DISK_FULL_MESSAGE })
  }
  // Sending the error from here hands it to Fastify's default handler.
  return reply.send(err)
}
