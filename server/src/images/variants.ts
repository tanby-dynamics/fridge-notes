// Image variants: given an Image's bytes, read its upright pixel size and decide
// whether it needs a display variant, and if so make it with sharp. A variant is
// at most 1600 px wide (never enlarged), WebP at quality 80, turned upright per
// its EXIF orientation, with all metadata (GPS included) left out.
import { Readable } from 'node:stream'
import sharp, { type Metadata } from 'sharp'

/** The widest a display variant gets. */
export const DISPLAY_MAX_WIDTH = 1600
/** An Image no wider than DISPLAY_MAX_WIDTH and no bigger than this is shown as it is. */
export const SMALL_IMAGE_BYTES = 1024 * 1024
/** WebP can't be taller (or wider) than this. */
const WEBP_MAX_DIMENSION = 16383

export const DISPLAY_MIME_TYPE = 'image/webp'

export interface PreparedImage {
  /** Upright pixel size, or null when the Image can't be read. */
  width: number | null
  height: number | null
  /** The display variant, when the Image gets one. */
  variant?: Buffer
}

// The server makes one variant at a time; libvips' operation cache would only
// hold on to memory between them.
sharp.cache(false)

/**
 * Looks at an Image's bytes (`bytes()` is called once per pass, each time
 * streaming them from the start) and makes its display variant when it needs
 * one. Never throws for a bad Image: a corrupt file, a HEIC or one with too
 * many pixels comes back with no variant, and no size when that can't be read.
 */
export async function prepareImage(size: number, bytes: () => AsyncIterable<Buffer>): Promise<PreparedImage> {
  let meta: Metadata
  try {
    meta = await Readable.from(bytes()).pipe(sharp()).metadata()
  } catch {
    return { width: null, height: null }
  }
  const upright = meta.autoOrient ?? { width: meta.width, height: meta.height }
  const { width, height } = upright
  if (!width || !height) return { width: null, height: null }
  const facts = { width, height }

  const animated = (meta.pages ?? 1) > 1 && (meta.format === 'gif' || meta.format === 'webp')
  if (animated) return facts
  if (width <= DISPLAY_MAX_WIDTH && size <= SMALL_IMAGE_BYTES) return facts
  const variantWidth = Math.min(width, DISPLAY_MAX_WIDTH)
  if (Math.round((height * variantWidth) / width) > WEBP_MAX_DIMENSION) return facts

  try {
    const variant = await Readable.from(bytes())
      .pipe(
        sharp()
          .autoOrient()
          .resize({ width: DISPLAY_MAX_WIDTH, withoutEnlargement: true })
          .webp({ quality: 80 }),
      )
      .toBuffer()
    return { ...facts, variant }
  } catch {
    // Readable header, undecodable body (or over sharp's pixel limit): shown as the original.
    return facts
  }
}
