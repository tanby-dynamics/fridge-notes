// The floating + (bottom-right): adds an Attachment at the cursor. The item
// picked decides the kind: anything picked with Image is an Image, and
// anything picked with File is a File, even an image file.
import type { AttachmentKind } from '@fridge-notes/shared'
import { useRef, useState, type MouseEvent } from 'react'

export function AddButton({ onFiles }: { onFiles: (files: File[], kind: AttachmentKind) => void }) {
  const [open, setOpen] = useState(false)
  const imagePicker = useRef<HTMLInputElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  // Buttons over the editor keep its cursor where it is, so inserts land there.
  const keepCursor = (e: MouseEvent) => e.preventDefault()

  const item = (label: string, picker: typeof filePicker, border: boolean) => (
    <button
      type="button"
      role="menuitem"
      className={`block w-full px-5 py-3 text-left ${border ? 'border-t border-stone-200' : ''}`}
      onMouseDown={keepCursor}
      onClick={() => {
        setOpen(false)
        picker.current?.click()
      }}
    >
      {label}
    </button>
  )

  const picker = (ref: typeof filePicker, kind: AttachmentKind) => (
    <input
      ref={ref}
      type="file"
      multiple
      hidden
      accept={kind === 'image' ? 'image/*' : undefined}
      data-testid={`${kind === 'image' ? 'image' : 'file'}-picker`}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? [])
        // Reset, so picking the same file again still fires change.
        e.target.value = ''
        onFiles(files, kind)
      }}
    />
  )

  return (
    <div className="fixed bottom-6 right-4 z-40 flex flex-col items-end gap-2">
      {open && (
        <div role="menu" className="overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200">
          {item('🖼 Image', imagePicker, false)}
          {item('📎 File', filePicker, true)}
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
      {picker(imagePicker, 'image')}
      {picker(filePicker, 'file')}
    </div>
  )
}
