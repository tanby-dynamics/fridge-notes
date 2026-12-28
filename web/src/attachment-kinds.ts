// What the client does differently for each kind of Attachment, in one table.
// The conversion, the editor, the Insert menu, the Attachments and links sheet and
// the PDF export read it instead of asking `kind === 'image'` for themselves.
import { ATTACHMENT_KINDS, type AttachmentKind } from '@fridge-notes/shared'
import { FileIcon, ImageIcon, type Icon } from './icons'

export interface KindTraits {
  /** The editor node that stands for one in a Note's document. */
  node: string
  /** Where its node goes: a block on a line of its own, or inline in a line (ADR 0003). */
  placement: 'block' | 'inline'
  /** What one is called when the Attachment itself isn't known. */
  name: string
  /** Its section in the Attachments and links sheet. */
  plural: string
  /** Its item in the Insert menu. */
  menuLabel: string
  /** Drawn beside its menu label (icons.tsx). */
  menuIcon: Icon
  /** What its file picker offers (an `accept` value); undefined for any type. */
  accept: string | undefined
  /** Whether View shows it in the full-screen strip. */
  viewable: boolean
}

export const KINDS: Readonly<Record<AttachmentKind, KindTraits>> = {
  image: {
    node: 'image',
    placement: 'block',
    name: 'Image',
    plural: 'Images',
    menuLabel: 'Insert Image',
    menuIcon: ImageIcon,
    accept: 'image/*',
    viewable: true,
  },
  file: {
    node: 'file',
    placement: 'inline',
    name: 'File',
    plural: 'Files',
    menuLabel: 'Insert File',
    menuIcon: FileIcon,
    accept: undefined,
    viewable: false,
  },
}

/** The kind whose editor node this is; undefined for a node that isn't an Attachment. */
export const kindOfNode = (type: string | undefined): AttachmentKind | undefined =>
  ATTACHMENT_KINDS.find((kind) => KINDS[kind].node === type)
