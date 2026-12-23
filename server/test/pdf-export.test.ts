// PDF export through the HTTP API, printed by a real Chromium. These tests
// run where Chromium is installed (the image, and CI) and are skipped with a
// message elsewhere; see pdf-support.ts.
import { describe, expect, it, vi } from 'vitest'
import { chromiumPath, manualClock, NO_CHROMIUM, readPdf } from './pdf-support.js'
import { multipart, startApp, type LogLine } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

async function newNote(app: App, content: { title: string | null; body: string }) {
  const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
  const saved = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: content })
  expect(saved.statusCode).toBe(200)
  return saved.json() as { id: number; createdAt: string }
}

const exportPdf = (app: App, id: number, tz = 'UTC') =>
  app.inject({ method: 'GET', url: `/api/notes/${id}/pdf?tz=${encodeURIComponent(tz)}`, headers: { host: 'fridge.lan:3000' } })

const withChromium = () => startApp({ env: { CHROMIUM_PATH: chromiumPath!, LOG_LEVEL: 'info' } })

describe.skipIf(!chromiumPath)(`PDF export (${chromiumPath ? `Chromium at ${chromiumPath}` : NO_CHROMIUM})`, () => {
  it('returns an inline PDF that holds the Title and the text', async () => {
    const { app } = await withChromium()
    const note = await newNote(app, { title: 'Boiler settings', body: 'Winter: 65 degrees\nSummer: off' })

    const res = await exportPdf(app, note.id)

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="Boiler settings\.pdf"/)
    const pdf = await readPdf(res.rawPayload)
    expect(pdf.text).toContain('Boiler settings')
    expect(pdf.text).toContain('Winter: 65 degrees')
    expect(pdf.text).toContain('Summer: off')
  })

  it('labels an untitled Note with its creation date in the client’s time zone, in the text and the filename', async () => {
    const { app } = await withChromium()
    const note = await newNote(app, { title: null, body: 'milk, eggs' })
    // UTC+14 all year, so its date and hour differ from UTC's.
    const there = new Date(Date.parse(note.createdAt) + 14 * 3600_000)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const day = `${there.getUTCDate()} ${months[there.getUTCMonth()]} ${there.getUTCFullYear()}`
    const time = `${there.getUTCHours() % 12 || 12}:${String(there.getUTCMinutes()).padStart(2, '0')}`

    const res = await app.inject({
      method: 'GET',
      url: `/api/notes/${note.id}/pdf?tz=Pacific%2FKiritimati`,
      headers: { 'accept-language': 'en-AU,en;q=0.9' },
    })

    expect(res.statusCode).toBe(200)
    const filename = decodeURIComponent(String(res.headers['content-disposition']).match(/filename\*=UTF-8''(.+)$/)![1]!)
    expect(filename).toContain(day)
    // A colon isn't safe in a filename.
    expect(filename).toContain(time.replace(':', '_'))
    expect(filename).toMatch(/\.pdf$/)
    const pdf = await readPdf(res.rawPayload)
    expect(pdf.text).toContain(day)
    expect(pdf.text).toContain(time)
    expect(pdf.text).toContain('milk, eggs')
  })

  it('keeps Links clickable, prints File pills that link to their download, and prints Images', async () => {
    const { app } = await withChromium()
    const { id } = (await app.inject({ method: 'POST', url: '/api/notes' })).json()
    const file = await upload(app, id, 'file', { filename: 'boiler-manual.pdf', type: 'application/pdf', bytes: Buffer.alloc(2048, 1) })
    const image = await upload(app, id, 'image', { filename: 'dial.png', type: 'image/png', bytes: PNG })
    await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: {
        title: 'Boiler',
        // A URL right before a token mustn't run into it.
        body: `Manual https://example.com/boiler[[attachment:${file.id}]] and www.example.org/parts.\n[[attachment:${image.id}]]\nThe end`,
      },
    })

    const res = await exportPdf(app, id)

    expect(res.statusCode).toBe(200)
    const pdf = await readPdf(res.rawPayload)
    // Every Link the sheet lists for the Note (noteLinks) is clickable in the PDF.
    const { links } = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(links).toHaveLength(2)
    expect(pdf.links).toEqual(expect.arrayContaining(links))
    expect(pdf.links).toEqual(
      expect.arrayContaining([
        'https://example.com/boiler',
        // The shared linkify rule, as the editor applies it.
        'https://www.example.org/parts',
        `http://fridge.lan:3000/api/attachments/${file.id}`,
      ]),
    )
    expect(pdf.text).toContain('boiler-manual.pdf')
    expect(pdf.text).toContain('2 KB')
    expect(pdf.text).toContain('The end')
    expect(pdf.images).toBe(1)
  })
})

// These fail before Chromium prints anything, so they run everywhere.
describe('a PDF export that fails', () => {
  const expectErrorPage = (res: Awaited<ReturnType<typeof exportPdf>>) => {
    expect(res.statusCode).toBe(500)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.body).toContain('Couldn’t export this note as a PDF')
  }

  it('returns a plain error page and logs the error when Chromium can’t start', async () => {
    const { app, logs } = await startApp({ env: { CHROMIUM_PATH: '/nowhere/chromium-headless-shell', LOG_LEVEL: 'info' } })
    const note = await newNote(app, { title: 'Boiler', body: '' })

    const res = await exportPdf(app, note.id)

    expectErrorPage(res)
    const logged = logs.find((l) => l.msg === 'pdf export failed')
    expect(logged).toMatchObject({ level: 50, noteId: note.id })
    expect(JSON.stringify(logged!.err)).toContain('/nowhere/chromium-headless-shell')
  })

  it.each([
    ['an untitled Note', null],
    ['a titled Note', 'Boiler'],
  ])('answers a time zone that doesn’t exist with a plain 400 page, for %s, and logs no server error', async (_, title) => {
    const { app, logs } = await startApp({ env: { LOG_LEVEL: 'info' } })
    const note = await newNote(app, { title, body: '' })

    const res = await exportPdf(app, note.id, 'Mars/Olympus_Mons')

    expect(res.statusCode).toBe(400)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.body).toContain('time zone')
    expect(logs.filter((l) => Number(l.level) >= 50)).toEqual([])
  })

  it('answers a Note that doesn’t exist with a plain 404 page', async () => {
    const { app } = await startApp()

    const res = await exportPdf(app, 999)

    expect(res.statusCode).toBe(404)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
  })
})

describe.skipIf(!chromiumPath)('the PDF browser', () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const browserPids = (logs: LogLine[]) => logs.filter((l) => l.msg === 'pdf browser started').map((l) => Number(l.pid))

  it('starts on the first export and closes after a minute without one', async () => {
    const clock = manualClock()
    const { app, logs } = await startApp({ env: { CHROMIUM_PATH: chromiumPath!, LOG_LEVEL: 'info' }, pdfClock: clock })
    const note = await newNote(app, { title: 'Idle', body: '' })
    expect(browserPids(logs)).toEqual([])

    expect((await exportPdf(app, note.id)).statusCode).toBe(200)
    const [pid] = browserPids(logs)
    expect(alive(pid!)).toBe(true)

    // Another export within the minute uses the same browser and starts the minute again.
    clock.advance(59_000)
    expect((await exportPdf(app, note.id)).statusCode).toBe(200)
    clock.advance(59_000)
    expect(browserPids(logs)).toEqual([pid])
    expect(alive(pid!)).toBe(true)

    clock.advance(1_000)
    await vi.waitFor(() => expect(logs.map((l) => l.msg)).toContain('pdf browser closed'), { timeout: 10_000 })
    await vi.waitFor(() => expect(alive(pid!)).toBe(false), { timeout: 10_000 })

    // The next export starts a new one.
    expect((await exportPdf(app, note.id)).statusCode).toBe(200)
    expect(browserPids(logs)).toHaveLength(2)
  })

  it('runs two exports at once one after the other', async () => {
    const { app, logs } = await withChromium()
    const a = await newNote(app, { title: 'First', body: 'one' })
    const b = await newNote(app, { title: 'Second', body: 'two' })

    const [ra, rb] = await Promise.all([exportPdf(app, a.id), exportPdf(app, b.id)])

    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200])
    expect((await readPdf(ra.rawPayload)).text).toContain('First')
    expect((await readPdf(rb.rawPayload)).text).toContain('Second')
    const steps = logs.map((l) => l.msg).filter((m) => m === 'pdf export started' || m === 'pdf exported')
    expect(steps).toEqual(['pdf export started', 'pdf exported', 'pdf export started', 'pdf exported'])
    expect(browserPids(logs)).toHaveLength(1)
  })
})

describe.skipIf(!chromiumPath)('the PDF’s filename', () => {
  const filenameOf = async (title: string) => {
    const { app } = await withChromium()
    const note = await newNote(app, { title, body: '' })
    const res = await exportPdf(app, note.id)
    expect(res.statusCode).toBe(200)
    const header = String(res.headers['content-disposition'])
    return {
      header,
      exact: decodeURIComponent(header.match(/filename\*=UTF-8''(.+)$/)![1]!),
      ascii: header.match(/filename="([^"]*)"/)![1]!,
    }
  }

  it('replaces characters that are unsafe in filenames', async () => {
    const { exact, ascii } = await filenameOf('Bills: 2026/27 <gas> "final"? a\\b|c*d')

    expect(exact).toBe('Bills_ 2026_27 _gas_ _final__ a_b_c_d.pdf')
    expect(ascii).toBe('Bills_ 2026_27 _gas_ _final__ a_b_c_d.pdf')
  })

  it('keeps accents and emoji in the exact name, with an ASCII fallback', async () => {
    const { exact, ascii } = await filenameOf('Café 🎂 list')

    expect(exact).toBe('Café 🎂 list.pdf')
    expect(ascii).toMatch(/^Caf_ _+ list\.pdf$/)
  })

  it('caps a very long Title', async () => {
    const { exact } = await filenameOf(`${'Shopping list for the whole street party '.repeat(10)}end`)

    expect(exact.endsWith('.pdf')).toBe(true)
    expect([...exact].length).toBeLessThanOrEqual(104)
    expect(exact.startsWith('Shopping list for the whole street party Shopping')).toBe(true)
    // Cut on a word, not left with a trailing space.
    expect(exact).not.toMatch(/ \.pdf$/)
  })
})

/** A 2×1 PNG, one red and one blue pixel. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC',
  'base64',
)

async function upload(app: App, noteId: number, kind: 'image' | 'file', file: { filename: string; type: string; bytes: Buffer }) {
  const res = await app.inject({ method: 'POST', url: `/api/notes/${noteId}/attachments?kind=${kind}`, ...multipart(file) })
  expect(res.statusCode).toBe(201)
  return res.json() as { id: number }
}