import { INCLUDE_ARCHIVED, noteLinks, ownAttachments, type SaveRequest } from '@fridge-notes/shared'
import type { FastifyPluginAsync } from 'fastify'
import type { AttachmentStore } from '../attachments/store.js'
import type { Note, NotesStore } from '../notes/store.js'
import { idParams } from './common.js'


// A save names the revision it started from. One that doesn't (a tab still
// running the app from before ADR 0005) is refused with a 400. It can name
// itself too, with a saveId, so it can be sent again without being saved twice,
// and say it's a Revert, which always keeps what it replaces as a Version.
const saveBody = {
  type: 'object',
  required: ['title', 'body', 'baseRevision'],
  additionalProperties: false,
  properties: {
    title: { type: ['string', 'null'] },
    body: { type: 'string' },
    baseRevision: { type: 'integer' },
    saveId: { type: 'string', minLength: 1, maxLength: 100 },
    revert: { type: 'boolean' },
  },
} as const

const versionParams = {
  type: 'object',
  required: ['id', 'versionId'],
  properties: { id: { type: 'integer', minimum: 1 }, versionId: { type: 'integer', minimum: 1 } },
} as const

export function notesRoutes(notes: NotesStore, attachments: AttachmentStore): FastifyPluginAsync {
  // Every Note goes out with its complete Attachments, which the editor needs to
  // resolve the body's tokens. An upload in progress isn't one yet.
  // The Links come with it too, for the Attachments and links sheet.
  const full = (note: Note) => {
    const own = attachments.list(note.id)
    return { ...note, attachments: own, links: noteLinks(note.body, ownAttachments(own)) }
  }
  const found = (note: Note | undefined) => note && full(note)

  return async (app) => {
    // archived=include takes in the Archived notes too ("Show archived notes").
    app.get<{ Querystring: { q?: string; archived?: typeof INCLUDE_ARCHIVED } }>(
      '/api/notes',
      {
        schema: {
          querystring: {
            type: 'object',
            properties: { q: { type: 'string' }, archived: { type: 'string', enum: [INCLUDE_ARCHIVED] } },
          },
        },
      },
      async (req) => {
        const options = { includeArchived: req.query.archived === INCLUDE_ARCHIVED }
        return req.query.q?.trim() ? notes.search(req.query.q, options) : notes.list(options)
      },
    )

    // What a Device with no Current note of its own (or one that's gone) shows.
    // Each Device remembers its own Current note; the server keeps none.
    app.get('/api/notes/latest', async () => full(notes.latestEdited()))

    app.post('/api/notes', async (_req, reply) => reply.code(201).send(full(notes.create())))

    app.get<{ Params: { id: number } }>(
      '/api/notes/:id',
      { schema: { params: idParams } },
      async (req, reply) => found(notes.get(req.params.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )

    // A save started from an out-of-date revision is refused with a 409 and the
    // Note as it is now, which the app merges with by line and saves again.
    // A save sent again with the saveId of one that went through is answered
    // with the Note as it is now, as saved.
    app.put<{ Params: { id: number }; Body: SaveRequest }>(
      '/api/notes/:id',
      { schema: { params: idParams, body: saveBody } },
      async (req, reply) => {
        const { baseRevision, saveId, revert, ...content } = req.body
        const result = notes.save(req.params.id, content, baseRevision, { saveId, revert })
        if (!result) return reply.code(404).send({ error: 'note not found' })
        return 'stale' in result ? reply.code(409).send(full(result.stale)) : full(result.saved)
      },
    )

    // Previous versions: a Note's Versions, newest first (ADR 0006).
    app.get<{ Params: { id: number } }>(
      '/api/notes/:id/versions',
      { schema: { params: idParams } },
      async (req, reply) => notes.versions(req.params.id) ?? reply.code(404).send({ error: 'note not found' }),
    )

    // One Version, with its Title and text.
    app.get<{ Params: { id: number; versionId: number } }>(
      '/api/notes/:id/versions/:versionId',
      { schema: { params: versionParams } },
      async (req, reply) =>
        notes.version(req.params.id, req.params.versionId) ?? reply.code(404).send({ error: 'version not found' }),
    )

    // Returns the Note the deleting Device shows next: the Latest edited remaining Note, or a new empty one.
    app.delete<{ Params: { id: number } }>(
      '/api/notes/:id',
      { schema: { params: idParams } },
      async (req, reply) => found(notes.delete(req.params.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )

    // Archives a Note (not an edit). Like a delete, returns the Note the archiving
    // Device shows next: the Latest edited note, or a new empty one.
    app.post<{ Params: { id: number } }>(
      '/api/notes/:id/archive',
      { schema: { params: idParams } },
      async (req, reply) => found(notes.archive(req.params.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )

    // Unarchives a Note (not an edit) and returns it: the unarchiving Device stays on it.
    app.post<{ Params: { id: number } }>(
      '/api/notes/:id/unarchive',
      { schema: { params: idParams } },
      async (req, reply) => found(notes.unarchive(req.params.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )

    // Pins a Note (not an edit) and returns it: the pinning Device stays on it.
    // An Archived note can't be pinned: refused with a 409 and the Note as it is.
    app.post<{ Params: { id: number } }>(
      '/api/notes/:id/pin',
      { schema: { params: idParams } },
      async (req, reply) => {
        const result = notes.pin(req.params.id)
        if (!result) return reply.code(404).send({ error: 'note not found' })
        return 'archived' in result ? reply.code(409).send(full(result.archived)) : full(result.pinned)
      },
    )

    // Unpins a Note (not an edit) and returns it, as pinning does.
    app.post<{ Params: { id: number } }>(
      '/api/notes/:id/unpin',
      { schema: { params: idParams } },
      async (req, reply) => found(notes.unpin(req.params.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )
  }
}
