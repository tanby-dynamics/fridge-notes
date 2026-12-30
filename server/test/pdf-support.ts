// What the PDF export tests share: finding Chromium, and reading a PDF back
// the way a reader would (its text and its link annotations) with pdf.js.
import { existsSync } from 'node:fs'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { DEFAULT_CHROMIUM_PATH } from '../src/config.js'

/**
 * The Chromium the exports run on: CHROMIUM_PATH, else Debian's headless shell
 * where the image installs it. Undefined where there's none, and the tests
 * that need it are skipped.
 */
export const chromiumPath: string | undefined = [process.env.CHROMIUM_PATH, DEFAULT_CHROMIUM_PATH].find(
  (p): p is string => !!p && existsSync(p),
)

export const NO_CHROMIUM =
  `needs Chromium: none at ${process.env.CHROMIUM_PATH ?? DEFAULT_CHROMIUM_PATH}. ` +
  'Install chromium-headless-shell (as the image does), or set CHROMIUM_PATH to a Chromium or headless-shell binary'

if (!chromiumPath) console.warn(`PDF export tests skipped: ${NO_CHROMIUM}`)

export interface ReadPdf {
  pages: number
  /** Every page's text, pages joined by newlines. */
  text: string
  /** The URI of every link annotation, in page order. */
  links: string[]
  /** How many Images are painted, across every page. */
  images: number
}

export async function readPdf(bytes: Uint8Array): Promise<ReadPdf> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false })
  const doc = await task.promise
  const texts: string[] = []
  const links: string[] = []
  let images = 0
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    texts.push(content.items.map((i) => ('str' in i ? i.str : '')).join(''))
    for (const a of await page.getAnnotations()) if (a.subtype === 'Link' && a.url) links.push(a.url)
    images += (await page.getOperatorList()).fnArray.filter((op) => op === OPS.paintImageXObject).length
  }
  const pages = doc.numPages
  await task.destroy()
  return { pages, text: texts.join('\n'), links, images }
}

/** Timers the test moves on by hand, for the exporter's idle timeout. */
export function manualTimers() {
  let now = 0
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  return {
    setTimeout(fn: () => void, ms: number): number {
      const id = nextId++
      timers.set(id, { at: now + ms, fn })
      return id
    },
    clearTimeout(id: unknown) {
      timers.delete(id as number)
    },
    /** Moves time on, running every timer that falls due. */
    advance(ms: number) {
      now += ms
      for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at > now) continue
        timers.delete(id)
        t.fn()
      }
    },
  }
}

export type ManualTimers = ReturnType<typeof manualTimers>
