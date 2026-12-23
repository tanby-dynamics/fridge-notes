// How a File is labelled on its pill. The PDF export prints the same pill.

/** The extension badge: up to four letters of the extension, or FILE. */
export const extLabel = (name: string): string =>
  name.includes('.') && !name.endsWith('.') ? name.split('.').pop()!.slice(0, 4).toUpperCase() : 'FILE'

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

/** Types a browser can show, which Open puts in a new tab; anything else downloads. */
export const opensInBrowser = (mimeType: string): boolean =>
  mimeType.startsWith('image/') || mimeType === 'application/pdf' || mimeType.startsWith('text/')
