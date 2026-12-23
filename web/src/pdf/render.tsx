// The print renderer: a Note as a whole HTML document, with the app's compiled
// Tailwind CSS (and its bundled font) inlined, for the server to print with
// Chromium (ADR 0002). Built on its own for Node with `npm run build:pdf`, to
// web/dist-pdf/render.js, which the server loads.
import { noteLabel, type NotePrinter } from '@fridge-notes/shared'
import { renderToStaticMarkup } from 'react-dom/server'
import appCss from '../index.css?inline'
import printCss from './print.css?inline'
import { PrintedNote } from './PrintedNote'

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export const noteHtml: NotePrinter['noteHtml'] = (note, options) => {
  const body = renderToStaticMarkup(<PrintedNote note={note} options={options} />)
  // The <title> becomes the PDF's own title, which the browser's viewer shows.
  return `<!doctype html>
<html lang="${escapeHtml(options.locale ?? 'en')}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(noteLabel(note, options))}</title>
<style>${appCss}</style>
<style>${printCss}</style>
</head>
<body class="text-stone-900">${body}</body>
</html>`
}
