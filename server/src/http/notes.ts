import { INCLUDE_ARCHIVED, noteLinks, ownAttachments } from '@fridge-notes/shared'
import type { FastifyPluginAsync } from 'fastify'
import type { AttachmentStore } from '../attachments/store.js'
import type { Note, NotesStore } from '../notes/store.js'
import { idParams } from './common.js'


const noteContentBody = {
  type: 'object',
  required: ['title', 'body'],
  additionalProperties: false,
  properties: {
    title: { type: ['string', 'null'] },
    body: { type: 'string' },
  },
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

    app.put<{ Params: { id: number }; Body: { title: string | null; body: string } }>(
      '/api/notes/:id',
      { schema: { params: idParams, body: noteContentBody } },
      async (req, reply) =>
        found(notes.save(req.params.id, req.body)) ?? reply.code(404).send({ error: 'note not found' }),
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
  }
}
