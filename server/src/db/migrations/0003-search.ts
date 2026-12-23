import { rebuildSearchIndex } from '../../search/index.js'
import type { Migration } from '../migrator.js'

// The search index (#25): one FTS5 row per Note, rowid = the Note's id.
// Diacritics are removed, so "cafe" finds "café". The app keeps it up to date,
// not triggers; Notes that already exist are indexed here.
export const migration0003: Migration = {
  version: 3,
  name: '0003-search',
  up(db) {
    db.exec(`
      CREATE VIRTUAL TABLE note_search USING fts5(
        title, body, filenames,
        tokenize = 'unicode61 remove_diacritics 2'
      );
    `)
    rebuildSearchIndex(db)
  },
}
