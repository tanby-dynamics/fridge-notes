// The frame shared by the confirmations, "Delete this note?" and "Replace
// everything?": a small centred modal panel over a dimmed backdrop, named by
// its heading. A tap on the backdrop doesn't close it; Escape and the buttons
// are each confirmation's to handle.
import { useId, type ReactNode } from 'react'

export interface ConfirmDialogProps {
  heading: ReactNode
  /** What follows the heading: the explanation and the buttons. */
  children: ReactNode
  /**
   * Keeps taps from reaching what it's opened over: a sheet whose backdrop tap
   * would otherwise close it.
   */
  containTaps?: boolean
}

export function ConfirmDialog({ heading, children, containTaps = false }: ConfirmDialogProps) {
  const headingId = useId()

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
      onClick={containTaps ? (e) => e.stopPropagation() : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-stone-900"
      >
        <h2 id={headingId} className="heading mb-1 text-lg">
          {heading}
        </h2>
        {children}
      </div>
    </div>
  )
}
