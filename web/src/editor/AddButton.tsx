// The floating + (bottom-right): adds an Attachment at the cursor. Photo comes
// with Images (#27); for now it offers File. Anything picked with File is a
// File, even a photo.
import { useRef, useState, type MouseEvent } from 'react'

export function AddButton({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [open, setOpen] = useState(false)
  const filePicker = useRef<HTMLInputElement>(null)
  // Buttons over the editor keep its cursor where it is, so inserts land there.
  const keepCursor = (e: MouseEvent) => e.preventDefault()

  return (
    <div className="fixed bottom-6 right-4 z-40 flex flex-col items-end gap-2">
      {open && (
        <div role="menu" className="overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200">
          <button
            type="button"
            role="menuitem"
            className="block w-full px-5 py-3 text-left"
            onMouseDown={keepCursor}
            onClick={() => {
              setOpen(false)
              filePicker.current?.click()
            }}
          >
            📎 File
          </button>
        </div>
      )}
      <button
        type="button"
        aria-label={open ? 'Close' : 'Add'}
        aria-expanded={open}
        className="h-14 w-14 rounded-full bg-sky-600 text-3xl leading-none text-white shadow-xl"
        onMouseDown={keepCursor}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? '×' : '+'}
      </button>
      <input
        ref={filePicker}
        type="file"
        multiple
        hidden
        data-testid="file-picker"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          // Reset, so picking the same file again still fires change.
          e.target.value = ''
          onFiles(files)
        }}
      />
    </div>
  )
}
