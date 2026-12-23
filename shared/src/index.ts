// What the server and the web client share: the domain's words for a Note's
// text, pure functions over it (Links, Attachment tokens, labels, which types
// open in the browser) and the print renderer's contract.
export { extractLinks, findLinks, noteLinks, type LinkMatch } from './links.js'
export { ATTACHMENT_KINDS, normaliseTitle, type AttachmentKind, type NoteText } from './note-text.js'
export { opensInBrowser } from './attachment-serving.js'
export { attachmentToken, ownAttachments, splitAtTokens, stripTokens, type TokenSegment } from './attachment-tokens.js'
export { creationDateLabel, noteLabel, type LabelZone } from './note-label.js'
export type { NotePrinter, PrintableNote, PrintAttachment, PrintOptions } from './note-print.js'
