// The static, ordered list of every migration. Add new ones at the end only.
import type { Migration } from '../migrator.js'
import { migration0001 } from './0001-notes.js'
import { migration0002 } from './0002-attachments.js'
import { migration0003 } from './0003-search.js'

export const migrations: readonly Migration[] = [migration0001, migration0002, migration0003]

export const LATEST_SCHEMA = migrations.length
