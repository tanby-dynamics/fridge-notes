// The print renderer: the web package's own components, built for Node to
// web/dist-pdf/render.js (`npm run build:pdf -w web`). Loaded on the first
// export, so a server without it still starts; that export then fails.
import type { NotePrinter } from '@fridge-notes/shared'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** web/dist-pdf/render.js, from either server/src/pdf or server/dist/pdf. */
const PRINTER_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web', 'dist-pdf', 'render.js')

/** Loads the renderer on first use; a failed load is tried again next time. */
export function loadPrinter(): () => Promise<NotePrinter> {
  let loaded: Promise<NotePrinter> | undefined
  return () => {
    loaded ??= (import(pathToFileURL(PRINTER_PATH).href) as Promise<NotePrinter>).catch((err: unknown) => {
      loaded = undefined
      throw new Error(`the print renderer at ${PRINTER_PATH} didn't load (run npm run build:pdf -w web)`, { cause: err })
    })
    return loaded
  }
}
