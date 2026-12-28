// The Insert menu in the top bar: adds an Attachment at the cursor. The item
// picked decides the kind: anything picked with Insert Image is an Image, and
// anything picked with Insert File is a File, even an image file. On a phone, Take
// photo opens the camera and adds the photo as an Image.
// Choosing an item closes the menu first; so do an outside tap and Escape.
import { ATTACHMENT_KINDS, type AttachmentKind } from '@fridge-notes/shared'
import { useRef, useState, type ChangeEvent, type MouseEvent } from 'react'
import { KINDS } from '../attachment-kinds'
import { CameraIcon, InsertIcon } from '../icons'
import { useDismiss } from '../use-dismiss'

// Touch-first devices are the ones whose browsers open the camera for a
// `capture` picker; elsewhere it would be a second Image picker.
const hasCamera = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

export function InsertMenu({ onPick }: { onPick: (files: File[], kind: AttachmentKind) => void }) {
  const [open, setOpen] = useState(false)
  const [camera] = useState(hasCamera)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, () => setOpen(false), open)
  // One hidden file picker per kind, and one for the camera.
  const pickers = useRef<Partial<Record<AttachmentKind, HTMLInputElement | null>>>({})
  const cameraPicker = useRef<HTMLInputElement | null>(null)
  // Buttons outside the editor keep its cursor where it is, so inserts land there.
  const keepCursor = (e: MouseEvent) => e.preventDefault()
  const picked = (kind: AttachmentKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    // Reset, so picking the same file again still fires change.
    e.target.value = ''
    onPick(files, kind)
  }
  const itemClass = (i: number) =>
    `flex w-full items-center gap-3 px-4 py-3 text-left ${i > 0 ? 'border-t border-stone-100 dark:border-stone-800' : ''}`

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Insert"
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-lg px-3 py-2.5"
        onMouseDown={keepCursor}
        onClick={() => setOpen((o) => !o)}
      >
        <InsertIcon className="h-6 w-6" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Insert"
          className="absolute right-0 top-full z-50 w-60 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700"
        >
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
              <CameraIcon />
              Take photo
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
              {KINDS[kind].menuIcon({})}
              {KINDS[kind].menuLabel}
            </button>
          ))}
        </div>
      )}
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
