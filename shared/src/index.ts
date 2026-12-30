// What the server and the web client share, so neither restates the other:
// the contract between them (the HTTP API's wire types and the print
// renderer's), and the pure rules for a Note's text (its Title, Links,
// Attachment tokens, labels, which types open in the browser).
export { BACKUP_PATH, DEFAULT_RESTORE_MODE, INCLUDE_ARCHIVED, RESTORE_MODE_RULES, RESTORE_MODES, RESTORE_PATH, type Attachment, type RestoreMode, type RestoreSummary, type ListOptions, type NoteSummary, type SaveOutcome, type SaveRequest, type SearchResult, type SnippetPart, type Version, type VersionSummary } from './api.js'
export { extractLinks, findLinks, noteLinks, type LinkMatch } from './links.js'
export { ATTACHMENT_KINDS, normaliseTitle, sameText, textOf, type AttachmentKind, type NoteText } from './note-text.js'
export { opensInBrowser } from './attachment-serving.js'
export { attachmentToken, ownAttachments, splitAtTokens, stripTokens, type TokenSegment } from './attachment-tokens.js'
export { creationDateLabel, noteLabel, type LabelZone } from './note-label.js'
export { PDF_MARGIN_MM, type NotePrinter, type PrintableNote, type PrintAttachment, type PrintOptions } from './note-print.js'
