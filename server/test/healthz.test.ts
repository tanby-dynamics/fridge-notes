import Database from 'better-sqlite3'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startApp } from './harness.js'

describe('GET /healthz', () => {
  it('reports ok and schema 1 on a fresh data directory', async () => {
    const { app } = await startApp()

    const res = await app.inject({ method: 'GET', url: '/healthz' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ok', schema: 1 })
  })
})

describe('the database file on a fresh data directory', () => {
  it('is created at schema 1 with incremental auto_vacuum and WAL', async () => {
    const { dataDir, close } = await startApp()
    await close()

    // The database file is what an operator backs up and restores, so its
    // settings are observable behaviour (ADR 0001).
    const db = new Database(join(dataDir, 'fridge-notes.db'), { readonly: true })
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(1)
      expect(db.pragma('auto_vacuum', { simple: true })).toBe(2) // 2 = INCREMENTAL
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
    } finally {
      db.close()
    }
  })

  it('stays at schema 1 when the app starts again', async () => {
    const first = await startApp()
    await first.close()

    const { app } = await startApp({ dataDir: first.dataDir })
    const res = await app.inject({ method: 'GET', url: '/healthz' })

    expect(res.json()).toEqual({ status: 'ok', schema: 1 })
  })
})
