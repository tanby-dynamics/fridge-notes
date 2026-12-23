// The Link pill: while the cursor is in a Link, it shows the full URL and an
// Open button, which is the only way a Link opens while editing.

export function LinkPill({ href }: { href: string }) {
  return (
    <div
      data-testid="link-pill"
      // Below the sticky top bar, over the Note.
      className="fixed inset-x-3 top-16 z-30 mx-auto flex max-w-prose items-center gap-2 rounded-full bg-stone-900 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg"
    >
      <span className="min-w-0 flex-1 truncate" title={href}>
        {href}
      </span>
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
