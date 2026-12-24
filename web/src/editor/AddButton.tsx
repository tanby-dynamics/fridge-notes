// The floating + (bottom-right): adds an Attachment at the cursor. The item
// picked decides the kind: anything picked with Image is an Image, and
// anything picked with File is a File, even an image file. On a phone, Take
// photo opens the camera and adds the photo as an Image.
import { ATTACHMENT_KINDS, type AttachmentKind } from '@fridge-notes/shared'
import { useRef, useState, type ChangeEvent, type MouseEvent } from 'react'
import { KINDS } from '../attachment-kinds'

// Touch-first devices are the ones whose browsers open the camera for a
// `capture` picker; elsewhere it would be a second Image picker.
const hasCamera = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

export function AddButton({ onPick }: { onPick: (files: File[], kind: AttachmentKind) => void }) {
  const [open, setOpen] = useState(false)
  const [camera] = useState(hasCamera)
  // One hidden file picker per kind, and one for the camera.
  const pickers = useRef<Partial<Record<AttachmentKind, HTMLInputElement | null>>>({})
  const cameraPicker = useRef<HTMLInputElement | null>(null)
  // Buttons over the editor keep its cursor where it is, so inserts land there.
  const keepCursor = (e: MouseEvent) => e.preventDefault()
  const picked = (kind: AttachmentKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    // Reset, so picking the same file again still fires change.
    e.target.value = ''
    onPick(files, kind)
  }
  const itemClass = (i: number) =>
    `block w-full px-5 py-3 text-left ${i > 0 ? 'border-t border-stone-200 dark:border-stone-800' : ''}`

  return (
    <div className="fixed bottom-6 right-4 z-40 flex flex-col items-end gap-2">
      {open && (
        <div role="menu" className="overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700">
          {camera && (
            <button
              type="button"
              role="menuitem"
              className={itemClass(0)}
              onMouseDown={keepCursor}
              onClick={() => {
                setOpen(false)
                cameraPicker.current?.click()
              }}
            >
              📷 Take photo
            </button>
          )}
          {ATTACHMENT_KINDS.map((kind, i) => (
            <button
              key={kind}
              type="button"
              role="menuitem"
              className={itemClass(camera ? i + 1 : i)}
              onMouseDown={keepCursor}
              onClick={() => {
                setOpen(false)
                pickers.current[kind]?.click()
              }}
            >
              {KINDS[kind].menuLabel}
            </button>
          ))}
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
      {ATTACHMENT_KINDS.map((kind) => (
        <input
          key={kind}
          ref={(el) => {
            pickers.current[kind] = el
          }}
          type="file"
          multiple
          hidden
          accept={KINDS[kind].accept}
          data-testid={`${kind}-picker`}
          onChange={picked(kind)}
        />
      ))}
      {camera && (
        <input
          ref={cameraPicker}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          data-testid="camera-picker"
          onChange={picked('image')}
        />
      )}
    </div>
  )
}
