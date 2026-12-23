// An Image's picture, as the editor and the PDF export both draw it: full
// width, keeping its aspect ratio, loaded from imageUrl (its display copy once
// there is one).
import type { ComponentProps } from 'react'
import { imageUrl } from '../api/attachments'

export interface NoteImageProps extends Omit<ComponentProps<'img'>, 'src' | 'alt'> {
  attachmentId: number
  /** The Image's filename, its alt text. */
  name: string
  /** Makes the src absolute, for a page that isn't served from the app (the PDF). */
  origin?: string
}

export function NoteImage({ attachmentId, name, origin, className = '', ...img }: NoteImageProps) {
  const src = imageUrl(attachmentId)
  return (
    <img
      src={origin ? new URL(src, origin).href : src}
      alt={name}
      className={`block h-auto w-full ${className}`}
      {...img}
    />
  )
}
