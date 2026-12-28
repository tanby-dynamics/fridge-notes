// The sheet frame shared by the Attachments and links sheet and the
// Backup/Restore dialog: a modal panel that slides up on a phone and is
// centred, fading in, from `sm` up. A tap on the backdrop asks to dismiss it;
// Escape and the panel's own buttons are each sheet's to handle.
import { useEffect, useState, type ReactNode } from 'react'

export interface SheetProps {
  /** The dialog's accessible name, when no element of it names it. */
  label?: string
  /** The id of the element that names the dialog, such as its heading. */
  labelledBy?: string
  /** A tap on the backdrop, outside the panel. */
  onBackdropTap: () => void
  children: ReactNode
  /** Shown over the sheet, inside its backdrop, such as a confirmation. */
  over?: ReactNode
}

export function Sheet({ label, labelledBy, onBackdropTap, children, over }: SheetProps) {
  // Mounted below the screen, then slid into place on the next frame.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center transition-colors duration-200 sm:items-center sm:p-6 ${shown ? 'bg-black/40' : 'bg-black/0'}`}
      onClick={onBackdropTap}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        className={`max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-stone-900 transition-[translate,opacity] duration-200 sm:rounded-2xl ${
          shown ? 'translate-y-0 sm:opacity-100' : 'translate-y-full sm:translate-y-0 sm:opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
      {over}
    </div>
  )
}
