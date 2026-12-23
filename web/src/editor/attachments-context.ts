import { createContext } from 'react'
import type { Attachment } from '../api/attachments'

/** The Note's complete Attachments, by id, for the editor's node views. */
export const AttachmentsContext = createContext<ReadonlyMap<number, Attachment>>(new Map())
