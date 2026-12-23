import { noteLinks } from '@fridge-notes/shared'
import type { FastifyPluginAsync } from 'fastify'
import type { AttachmentStore } from '../attachments/store.js'
import type { Note, NotesStore } from '../notes/store.js'

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
} as const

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
    const ids = new Set(own.map((a) => a.id))
    return { ...note, attachments: own, links: noteLinks(note.body, (id) => ids.has(id)) }
  }
  const found = (note: Note | undefined) => note && full(note)

  return async (app) => {
    app.get('/api/current', async () => full(notes.current()))

    app.put<{ Body: { id: number } }>(
      '/api/current',
      {
        schema: {
          body: {
            type: 'object',
            required: ['id'],
            additionalProperties: false,
            properties: { id: { type: 'integer', minimum: 1 } },
          },
        },
      },
      async (req, reply) => found(notes.setCurrent(req.body.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )

    app.get<{ Querystring: { q?: string } }>(
      '/api/notes',
      { schema: { querystring: { type: 'object', properties: { q: { type: 'string' } } } } },
      async (req) => (req.query.q?.trim() ? notes.search(req.query.q) : notes.list()),
    )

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

    // Returns the Current note afterwards, which may be another Note or a new empty one.
    app.delete<{ Params: { id: number } }>(
      '/api/notes/:id',
      { schema: { params: idParams } },
      async (req, reply) => found(notes.delete(req.params.id)) ?? reply.code(404).send({ error: 'note not found' }),
    )
  }
}
