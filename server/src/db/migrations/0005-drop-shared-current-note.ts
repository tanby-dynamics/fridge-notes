import type { Migration } from '../migrator.js'

// The Current note is per Device (#44): each Device remembers its own, falling
// back to the Latest edited note. The single-row table that held one shared
// Current note for every Device goes. Nothing references it.
export const migration0005: Migration = {
  version: 5,
  name: '0005-drop-shared-current-note',
  up(db) {
    db.exec('DROP TABLE current_note')
  },
}
