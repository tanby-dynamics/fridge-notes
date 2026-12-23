import { describe, expect, it } from 'vitest'
import { opensInBrowser } from './attachment-serving.js'

describe('opensInBrowser', () => {
  it.each(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'application/pdf', 'text/plain', 'video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/ogg'])(
    'shows %s in the browser',
    (type) => expect(opensInBrowser(type)).toBe(true),
  )

  it.each(['text/html', 'image/svg+xml', 'application/xhtml+xml', 'application/xml', 'text/xml', 'text/csv', 'text/javascript', 'image/heic', 'application/zip', 'application/octet-stream', ''])(
    'downloads %s',
    (type) => expect(opensInBrowser(type)).toBe(false),
  )

  it('ignores case and parameters', () => {
    expect(opensInBrowser('Text/Plain; charset=utf-8')).toBe(true)
    expect(opensInBrowser('APPLICATION/PDF')).toBe(true)
    expect(opensInBrowser('TEXT/HTML; charset=utf-8')).toBe(false)
  })
})
