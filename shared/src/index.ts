// Pure functions over a Note's stored text, shared by the server and the web client.
export { extractLinks, findLinks, type LinkMatch } from './links.js'
export { attachmentToken, splitAtTokens, stripTokens, type TokenSegment } from './attachment-tokens.js'
