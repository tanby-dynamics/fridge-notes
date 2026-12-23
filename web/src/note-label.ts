// How a Note is labelled: its Title, or its creation-date label when untitled.
// Shared by the editor, the top bar and (later) the notes list and PDF export.

const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

/** For example "Wed, 23 Dec 2026, 10:30 am", in the browser's locale and time zone. */
export const creationDateLabel = (createdAt: string): string => dateTimeFormat.format(new Date(createdAt))

export const noteLabel = (note: { title: string | null; createdAt: string }): string =>
  note.title ?? creationDateLabel(note.createdAt)
