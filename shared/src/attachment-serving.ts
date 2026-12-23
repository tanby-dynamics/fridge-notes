// Which Attachments a browser shows rather than downloads. The server serves
// exactly these inline (always with nosniff), and Open puts exactly these in a
// new tab; everything else downloads. HTML, SVG and the rest of what could run
// script on the app's origin are never inline.

/** Raster image types a browser shows as they are. */
const RASTER_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])

/** The media type alone, lower case, without parameters such as charset. */
const essence = (mimeType: string): string => mimeType.split(';')[0]!.trim().toLowerCase()

/**
 * Whether an Attachment of this type is shown in the browser: a raster Image,
 * a PDF, plain text, or any video or audio (which can then be seeked).
 */
export function opensInBrowser(mimeType: string): boolean {
  const type = essence(mimeType)
  return (
    RASTER_IMAGE_TYPES.has(type) ||
    type === 'application/pdf' ||
    type === 'text/plain' ||
    type.startsWith('video/') ||
    type.startsWith('audio/')
  )
}
