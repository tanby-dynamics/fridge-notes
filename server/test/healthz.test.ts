import Database from 'better-sqlite3'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LATEST_SCHEMA } from '../src/db/migrations/index.js'
import { startApp } from './harness.js'

describe('GET /healthz', () => {
  it('reports ok and the latest schema on a fresh data directory', async () => {
    const { app } = await startApp()

    const res = await app.inject({ method: 'GET', url: '/healthz' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ok', schema: LATEST_SCHEMA })
  })
})

describe('the database file on a fresh data directory', () => {
  it('is created at the latest schema with incremental auto_vacuum and WAL', async () => {
    const { dataDir, close } = await startApp()
    await close()

    // The database file is what an operator backs up and restores, so its
    // settings are observable behaviour (ADR 0001).
    const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA)
      expect(db.pragma('auto_vacuum', { simple: true })).toBe(2) // 2 = INCREMENTAL
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
    } finally {
      db.close()
    }
  })

  it('stays at the latest schema when the app starts again', async () => {
    const first = await startApp()
    await first.close()

    const { app } = await startApp({ dataDir: first.dataDir })
    const res = await app.inject({ method: 'GET', url: '/healthz' })

    expect(res.json()).toEqual({ status: 'ok', schema: LATEST_SCHEMA })
  })
})
