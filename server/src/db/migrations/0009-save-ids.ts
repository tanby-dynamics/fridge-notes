import type { Migration } from '../migrator.js'

// Save ids (ADR 0005): a save can name itself, so it can be sent again
// without being saved twice. Unsaved text a tab kept in the browser records
// the save it sent as it closed; whichever tab finds that text next sends the
// save again, and if the server has been through it already, it answers with
// the Note as it is now and the text is known to be saved. A Note's save ids
// go with it.
export const migration0009: Migration = {
  version: 9,
  name: '0009-save-ids',
  up(db) {
    db.exec(`
      CREATE TABLE save_ids (
        save_id TEXT PRIMARY KEY,
        note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE
      );
      CREATE INDEX save_ids_by_note ON save_ids (note_id);
    `)
  },
}
