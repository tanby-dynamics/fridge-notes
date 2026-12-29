// The words both sides use for a Note's content (GLOSSARY.md): its Title and
// body, and the two kinds of Attachment.

/** An Attachment is an Image (shown in the Note) or a File (a pill). */
export type AttachmentKind = 'image' | 'file'
export const ATTACHMENT_KINDS: readonly AttachmentKind[] = ['image', 'file']

/** A Note's Title and body, as stored (ADR 0003). */
export interface NoteText {
  /** null when the Note is untitled. */
  title: string | null
  /** Plain text, one line per paragraph. */
  body: string
}

/** Just the Title and body of something that has them, such as a whole Note. */
export const textOf = ({ title, body }: NoteText): NoteText => ({ title, body })

/** Whether two texts have the same Title and body. */
export const sameText = (a: NoteText, b: NoteText): boolean => a.title === b.title && a.body === b.body

/** A Title as it's stored: trimmed, and null when it's empty or blank (untitled). */
export const normaliseTitle = (title: string | null): string | null =>
  title === null || title.trim() === '' ? null : title.trim()
