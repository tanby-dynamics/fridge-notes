// ⋯ → Export PDF. The tab opens straight away, in the same task as the tap, so
// the browser doesn't block it as a pop-up; it says "Preparing PDF…" while any
// pending autosave is flushed (so the PDF has what was just typed) and the
// server renders. Then the tab is pointed at the PDF, or the server's error page.

/** Where a Note's PDF is served, for this browser's time zone, so its dates match the screen. */
export const pdfUrl = (noteId: number, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string =>
  `/api/notes/${noteId}/pdf?${new URLSearchParams({ tz: timeZone })}`

const PREPARING = 'Preparing PDF…'

export function exportPdf(noteId: number, flush: () => Promise<void>): void {
  const tab = window.open('', '_blank')
  if (tab) {
    tab.document.title = PREPARING
    const p = tab.document.createElement('p')
    p.textContent = PREPARING
    p.style.cssText = 'font: 1rem system-ui, sans-serif; color: #57534e; margin: 2rem; text-align: center'
    tab.document.body.append(p)
  }
  const show = () => {
    const url = pdfUrl(noteId)
    // Pop-ups blocked after all: show it in this tab instead.
    if (tab) tab.location.href = url
    else window.location.href = url
  }
  // A save that fails keeps its change for later; export what the server has.
  flush().then(show, show)
}
