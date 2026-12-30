// The PDF exporter: prints HTML with Chromium's headless shell through
// puppeteer-core (ADR 0002). One browser, launched on the first export and
// closed after a minute idle, so it costs no memory when nobody exports.
// Exports run one at a time. Each page runs no JavaScript and reaches no
// network: the only requests it may make (for Images) are answered in process.
import type { FastifyBaseLogger } from 'fastify'
import { basename } from 'node:path'
import { PDF_MARGIN_MM } from '@fridge-notes/shared'
import puppeteer, { type Browser, type HTTPRequest } from 'puppeteer-core'
import { createSerialQueue } from '../serial-queue.js'

/** How long the browser stays up after the last export. */
export const IDLE_CLOSE_MS = 60_000
/** How long one export may take, launch included, before it fails. */
export const EXPORT_TIMEOUT_MS = 60_000
/** A4 portrait's margins, which PrintedNote's Image height cap allows for. */
const MARGIN = `${PDF_MARGIN_MM}mm`

/** Page numbers, centred in the bottom margin: "2 / 3". Chromium fills the spans in. */
const FOOTER = `<div style="width:100%;text-align:center;font:9px sans-serif;color:#78716c">
<span class="pageNumber"></span> / <span class="totalPages"></span></div>`

/** A response for one of the page's requests, served without the network. */
export interface Served {
  status: number
  contentType?: string
  body: Buffer
}

export interface PrintJob {
  /** A whole HTML document. */
  html: string
  /** The IANA time zone the page runs in, so any date Chromium shows matches the client. */
  timeZone: string
  /** Answers the page's request for `url`, or undefined to refuse it. */
  serve: (url: string) => Promise<Served | undefined>
}

/** The timer functions the idle close uses. Tests pass ones they move on by hand. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface PdfExporter {
  /** Prints the job as a PDF, after any export already running. */
  print(job: PrintJob): Promise<Uint8Array>
  /** Closes the browser, if it's up, after any export in progress. */
  close(): Promise<void>
}

export function createPdfExporter({
  executablePath,
  log,
  timers = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout) },
}: {
  executablePath: string
  log: FastifyBaseLogger
  timers?: Timers
}): PdfExporter {
  let browser: Browser | undefined
  let idleTimer: unknown
  // Every export and close joins this queue, so they run one at a time.
  const serially = createSerialQueue()

  async function openBrowser(): Promise<Browser> {
    if (browser?.connected) return browser
    const launched = await puppeteer.launch({
      executablePath,
      // Debian's chromium-headless-shell is the old headless mode, shipped on
      // its own; a full Chromium binary runs the new one.
      headless: /headless[-_]shell/i.test(basename(executablePath)) ? 'shell' : true,
      // No sandbox: the container runs unprivileged without the capabilities
      // Chromium's sandbox needs. The page runs no script and has no network.
      // No zygote: without the sandbox it buys nothing, and under QEMU (CI's
      // arm64 smoke test) its forked children die with SIGTRAP, taking the
      // GPU process and then the browser with them.
      args: ['--no-sandbox', '--no-zygote', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none'],
      timeout: EXPORT_TIMEOUT_MS,
    })
    const pid = launched.process()?.pid
    launched.on('disconnected', () => {
      if (browser === launched) browser = undefined
    })
    log.info({ pid }, 'pdf browser started')
    browser = launched
    return launched
  }

  async function closeBrowser(reason: string) {
    const open = browser
    browser = undefined
    if (!open) return
    const pid = open.process()?.pid
    await open.close().catch((err: unknown) => {
      log.warn({ err }, 'pdf browser did not close cleanly')
      open.process()?.kill('SIGKILL')
    })
    log.info({ pid, reason }, 'pdf browser closed')
  }

  async function render({ html, timeZone, serve }: PrintJob): Promise<Uint8Array> {
    const page = await (await openBrowser()).newPage()
    try {
      page.setDefaultTimeout(EXPORT_TIMEOUT_MS)
      await page.setJavaScriptEnabled(false)
      await page.emulateTimezone(timeZone)
      await page.emulateMediaType('print')
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
      await page.setRequestInterception(true)
      page.on('request', (req) => void answer(req, serve))
      await page.setContent(html, { waitUntil: 'load', timeout: EXPORT_TIMEOUT_MS })
      return await page.pdf({
        format: 'A4',
        margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: FOOTER,
        timeout: EXPORT_TIMEOUT_MS,
      })
    } finally {
      await page.close().catch(() => {})
    }
  }

  return {
    print(job) {
      return serially(async () => {
        timers.clearTimeout(idleTimer)
        const startedAt = Date.now()
        log.info('pdf export started')
        try {
          const pdf = await render(job)
          log.info({ bytes: pdf.length, tookMs: Date.now() - startedAt }, 'pdf exported')
          return pdf
        } finally {
          timers.clearTimeout(idleTimer)
          idleTimer = timers.setTimeout(() => void serially(() => closeBrowser('idle')), IDLE_CLOSE_MS)
        }
      })
    },
    close() {
      timers.clearTimeout(idleTimer)
      return serially(() => closeBrowser('shutdown'))
    },
  }
}

async function answer(req: HTTPRequest, serve: PrintJob['serve']) {
  if (req.isInterceptResolutionHandled()) return
  const url = req.url()
  try {
    if (url.startsWith('data:')) return await req.continue()
    const served = await serve(url)
    if (!served) return await req.abort('blockedbyclient')
    await req.respond({ status: served.status, contentType: served.contentType, body: served.body })
  } catch {
    // The page has gone (a failed export); nothing is waiting for the answer.
  }
}
