// Links (GLOSSARY.md): URLs in a Note's text, made clickable. They are not
// stored or marked up; they are found again whenever text renders (ADR 0003).
// This is the one linkify rule: the editor marks exactly these ranges, and the
// server lists and exports exactly these URLs.
import { find } from 'linkifyjs'
import { stripTokens } from './attachment-tokens.js'

export interface LinkMatch {
  /** The URL to open: the matched text, with `https://` added to a `www.` address. */
  href: string
  /** Offset of the first character of the Link in the text. */
  start: number
  /** Offset just past the last character of the Link in the text. */
  end: number
}

// Only web addresses become Links: an explicit http(s):// URL, or a www. host.
// Bare domains and email addresses are left as text, so that filenames such as
// "video.mov" or "readme.md" (real top-level domains) never turn into Links.
const WEB_ADDRESS = /^(?:https?:\/\/|www\.)/i

/** Every Link in `text`, in text order, with its position. */
export function findLinks(text: string): LinkMatch[] {
  return find(text, 'url', { defaultProtocol: 'https' })
    .filter((m) => m.isLink && WEB_ADDRESS.test(m.value))
    .map((m) => ({ href: m.href, start: m.start, end: m.end }))
}

/** The URLs of the Links in `text`, in text order, with duplicates removed. */
export function extractLinks(text: string): string[] {
  return [...new Set(findLinks(text).map((m) => m.href))]
}

/**
 * The Links of a Note's body, as the Attachments and links sheet and PDF export
 * list them: in text order, with duplicates removed. The Note's own Attachment
 * tokens are taken out first, so a URL next to one isn't extended into it.
 */
export function noteLinks(body: string, isOwnAttachment: (id: number) => boolean): string[] {
  return extractLinks(stripTokens(body, isOwnAttachment))
}