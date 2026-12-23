// Pure functions over a Note's stored text, shared by the server and the web client.
export { extractLinks, findLinks, noteLinks, type LinkMatch } from './links.js'
export { opensInBrowser } from './attachment-serving.js'
export { attachmentToken, splitAtTokens, stripTokens, type TokenSegment } from './attachment-tokens.js'
export { creationDateLabel, noteLabel, type LabelZone } from './note-label.js'
export type { NotePrinter, PrintableNote, PrintAttachment, PrintOptions } from './note-print.js'
