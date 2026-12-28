// The Link pill: while the cursor is in a Link, it shows the full URL, wrapped
// onto as many lines as it needs, a Copy button, which puts the URL on the
// clipboard, and an Open button, which opens it (on a desktop, Ctrl-clicking
// the Link opens it too). The editor renders it into the top bar's slot, so it
// floats just under the whole sticky header (banner included), over the note
// column.

import { useEffect, useState } from 'react'

const COPIED_FOR_MS = 1500

export function LinkPill({ href }: { href: string }) {
  const [copied, setCopied] = useState(false)

  // A different Link: its URL hasn't been copied yet.
  useEffect(() => setCopied(false), [href])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(href)
      setCopied(true)
    } catch {
      // No clipboard access (an insecure origin, or permission refused): nothing to show.
    }
  }

  return (
    <div
      data-testid="link-pill"
      className="pointer-events-auto mx-auto flex max-w-prose items-center gap-2 rounded-2xl bg-stone-900 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg dark:bg-stone-700"
    >
      <span data-testid="link-pill-url" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {href}
      </span>
      <button
        type="button"
        onClick={copy}
        // Keep the cursor in the Note, so the pill stays put.
        onMouseDown={(e) => e.preventDefault()}
        className="shrink-0 rounded-full bg-stone-700 px-3 py-1 font-semibold dark:bg-stone-600"
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        // Keep the cursor in the Note, so the pill stays put.
        onMouseDown={(e) => e.preventDefault()}
        className="shrink-0 rounded-full bg-sky-500 px-3 py-1 font-semibold"
      >
        Open
      </a>
    </div>
  )
}
