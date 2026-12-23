import type { FastifyPluginAsync } from 'fastify'
import type { NotesStore } from '../notes/store.js'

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

export function notesRoutes(notes: NotesStore): FastifyPluginAsync {
  return async (app) => {
    app.get('/api/current', async () => notes.current())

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
      async (req, reply) => notes.setCurrent(req.body.id) ?? reply.code(404).send({ error: 'note not found' }),
    )

    app.get('/api/notes', async () => notes.list())

    app.post('/api/notes', async (_req, reply) => reply.code(201).send(notes.create()))

    app.get<{ Params: { id: number } }>(
      '/api/notes/:id',
      { schema: { params: idParams } },
      async (req, reply) => notes.get(req.params.id) ?? reply.code(404).send({ error: 'note not found' }),
    )

    app.put<{ Params: { id: number }; Body: { title: string | null; body: string } }>(
      '/api/notes/:id',
      { schema: { params: idParams, body: noteContentBody } },
      async (req, reply) =>
        notes.save(req.params.id, req.body) ?? reply.code(404).send({ error: 'note not found' }),
    )
  }
}
