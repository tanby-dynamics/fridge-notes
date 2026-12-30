// The test clock (TEST_CLOCK, development and test only): POST
// { advanceMs } moves the server's clock on, so API and e2e tests can try
// rules that wait minutes or days (#69). Answers with the server's time after
// the move. Never registered unless TEST_CLOCK is set.
import type { FastifyPluginAsync } from 'fastify'
import type { MovableClock } from '../clock.js'

export const TEST_CLOCK_PATH = '/api/test/clock'

export function testClockRoutes(clock: MovableClock): FastifyPluginAsync {
  return async (app) => {
    app.post<{ Body: { advanceMs: number } }>(
      TEST_CLOCK_PATH,
      {
        schema: {
          body: {
            type: 'object',
            required: ['advanceMs'],
            additionalProperties: false,
            properties: { advanceMs: { type: 'integer', minimum: 0 } },
          },
        },
      },
      async (req) => {
        clock.advance(req.body.advanceMs)
        return { now: clock.now().toISOString() }
      },
    )
  }
}
