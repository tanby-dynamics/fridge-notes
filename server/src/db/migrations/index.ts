// The static, ordered list of every migration. Add new ones at the end only.
import type { Migration } from '../migrator.js'
import { migration0001 } from './0001-notes.js'
import { migration0002 } from './0002-attachments.js'
import { migration0003 } from './0003-search.js'
import { migration0004 } from './0004-display-variants.js'
import { migration0005 } from './0005-drop-shared-current-note.js'
import { migration0006 } from './0006-archived-notes.js'
import { migration0007 } from './0007-staged-attachments.js'
import { migration0008 } from './0008-restored-saves.js'
import { migration0009 } from './0009-save-ids.js'
import { migration0010 } from './0010-note-ids-never-reused.js'
import { migration0011 } from './0011-versions.js'
import { migration0012 } from './0012-version-due-times.js'
import { migration0013 } from './0013-pinned-notes.js'

export const migrations: readonly Migration[] = [
  migration0001,
  migration0002,
  migration0003,
  migration0004,
  migration0005,
  migration0006,
  migration0007,
  migration0008,
  migration0009,
  migration0010,
  migration0011,
  migration0012,
  migration0013,
]

export const LATEST_SCHEMA = migrations.length
