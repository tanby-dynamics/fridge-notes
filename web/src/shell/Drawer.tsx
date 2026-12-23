// The phone drawer: slides in from the left over a backdrop. Tapping the
// backdrop or pressing Escape closes it. Wide screens use the sidebar instead.
import { useEffect, type ReactNode } from 'react'

export interface DrawerProps {
  open: boolean
  onClose: () => void
  children: ReactNode
}

export function Drawer({ open, onClose, children }: DrawerProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    // `invisible` once closed takes it out of the tab order and the
    // accessibility tree; the visibility transition keeps it shown while it slides out.
    <div
      className={`fixed inset-0 z-50 transition-[visibility] duration-200 lg:hidden ${open ? 'visible' : 'invisible'}`}
      inert={!open}
    >
      <div
        className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notes list"
        className={`absolute inset-y-0 left-0 w-[85%] max-w-sm bg-white shadow-2xl transition-transform duration-200 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {children}
      </div>
    </div>
  )
}
