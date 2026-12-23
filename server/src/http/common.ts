// Pieces the HTTP routes share.

/** An `:id` route param, or a body of just `{ id }`: a Note's or an Attachment's id. */
export const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
} as const

/**
 * A Content-Disposition header (RFC 6266): an ASCII filename for old clients,
 * with anything a quoted string can't carry as `_`, and the exact one in UTF-8.
 */
export function contentDisposition(type: 'inline' | 'attachment', filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}
