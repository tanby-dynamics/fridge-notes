import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LATEST_SCHEMA } from '../src/db/migrations/index.js'
import { startApp } from './harness.js'

const serverPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

describe('the startup log line', () => {
  it('names the version, schema version, data dir, free disk and upload cap', async () => {
    const { logs, dataDir } = await startApp({ env: { LOG_LEVEL: 'info', MAX_UPLOAD_MB: '256' } })

    const started = logs.find((l) => l.msg === 'fridge-notes started')

    expect(started).toMatchObject({
      version: serverPackage.version,
      schema: LATEST_SCHEMA,
      dataDir,
      maxUploadMb: 256,
    })
    expect(started!.freeDiskBytes).toBeGreaterThan(0)
  })
})

describe('request logging', () => {
  it('writes one line per request, with the method, URL, status and time, and no body', async () => {
    const { app, logs } = await startApp({ env: { LOG_LEVEL: 'info' } })
    const note = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()
    logs.length = 0

    await app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      payload: { title: 'Secret shopping list', body: 'wifi password hunter2', baseRevision: note.revision },
    })

    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      statusCode: 200,
      responseTime: expect.any(Number),
    })
    expect(JSON.stringify(logs)).not.toContain('hunter2')
  })
})
