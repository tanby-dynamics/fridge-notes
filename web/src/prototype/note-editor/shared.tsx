// PROTOTYPE (wayfinder ticket #3): pieces shared by the note editor variants.
// Attachments live in memory as object URLs; nothing is persisted.
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { Extension, Node, type Editor, type JSONContent } from '@tiptap/core'
import { ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Document } from '@tiptap/extension-document'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Text } from '@tiptap/extension-text'
import { HardBreak } from '@tiptap/extension-hard-break'
import { Link } from '@tiptap/extension-link'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import { Plugin } from '@tiptap/pm/state'
import type { ComponentType } from 'react'

// ---------- attachment store ----------

export type Kind = 'image' | 'file'
export type Attachment = { id: string; kind: Kind; name: string; size: number; type: string; url: string }

const store = new Map<string, Attachment>()
let counter = 0 // crypto.randomUUID needs a secure context, and phones on the LAN use plain http

export function addAttachment(blob: Blob, name: string, force?: Kind): Attachment {
  const kind: Kind = force ?? (blob.type.startsWith('image/') ? 'image' : 'file')
  const a: Attachment = {
    id: `att-${++counter}`,
    kind,
    name,
    size: blob.size,
    type: blob.type || 'application/octet-stream',
    url: URL.createObjectURL(blob),
  }
  store.set(a.id, a)
  return a
}
export const getAttachment = (id: string) => store.get(id)

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}
export const extLabel = (name: string) => (name.includes('.') ? name.split('.').pop()!.slice(0, 4).toUpperCase() : 'FILE')

export function openAttachment(a: Attachment) {
  const viewable = a.type.startsWith('image/') || a.type === 'application/pdf' || a.type.startsWith('text/')
  const el = document.createElement('a')
  el.href = a.url
  if (viewable) {
    el.target = '_blank'
    el.rel = 'noopener'
  } else el.download = a.name
  el.click()
}

function svgBlob(w: number, h: number, label: string, hue: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,75%)"/><stop offset="1" stop-color="hsl(${hue + 60},60%,45%)"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<text x="50%" y="50%" font-family="sans-serif" font-size="${Math.round(w / 14)}" fill="white" text-anchor="middle">${label}</text></svg>`
  return new Blob([svg], { type: 'image/svg+xml' })
}

export const seed = {
  wide: addAttachment(svgBlob(1600, 500, 'Wide image 1600×500', 190), 'panorama.svg'),
  tall: addAttachment(svgBlob(600, 1500, 'Tall 600×1500', 20), 'receipt.svg'),
  wifi: addAttachment(
    new Blob(['Guest Wi-Fi: fridge-guest\nPassword: correct horse battery staple\n'], { type: 'text/plain' }),
    'wifi-details.txt',
  ),
  firmware: addAttachment(new Blob([new Uint8Array(2_400_000)], { type: 'application/octet-stream' }), 'router-firmware-backup.bin'),
}

// ---------- seed content helpers ----------

export const t = (text: string): JSONContent => ({ type: 'text', text })
export const link = (href: string): JSONContent => ({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] })
export const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
export const img = (a: Attachment): JSONContent => ({ type: 'image', attrs: { attachmentId: a.id } })
export const file = (a: Attachment): JSONContent => ({ type: 'file', attrs: { attachmentId: a.id } })

// ---------- nodes ----------

const attachmentIdAttr = {
  attachmentId: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-attachment-id'),
    renderHTML: (attrs: Record<string, unknown>) => ({ 'data-attachment-id': attrs.attachmentId }),
  },
}

export function makeImageNode(View: ComponentType<NodeViewProps>) {
  return Node.create({
    name: 'image',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes: () => attachmentIdAttr,
    // Only our own Images parse; an <img> pasted from a web page is dropped.
    parseHTML: () => [{ tag: 'img[data-attachment-id]' }],
    renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
    addNodeView: () => ReactNodeViewRenderer(View as never),
  })
}

export function makeFileNode(View: ComponentType<NodeViewProps>, inline: boolean) {
  return Node.create({
    name: 'file',
    group: inline ? 'inline' : 'block',
    inline,
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes: () => attachmentIdAttr,
    parseHTML: () => [{ tag: '[data-file][data-attachment-id]' }],
    renderHTML: ({ HTMLAttributes }) => [inline ? 'span' : 'div', { ...HTMLAttributes, 'data-file': '' }],
    addNodeView: () => ReactNodeViewRenderer(View as never),
  })
}

export function insertFiles(editor: Editor, files: File[], force?: Kind) {
  if (!files.length) return
  const content = files.map((f) => {
    const a = addAttachment(f, f.name || 'pasted-image.png', force)
    return { type: a.kind, attrs: { attachmentId: a.id } }
  })
  editor.chain().focus().insertContent(content).run()
}

/** Pasted or dropped files become Attachments at the cursor. */
const AttachmentPaste = Extension.create({
  name: 'attachmentPaste',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        props: {
          handlePaste: (_view, e) => {
            const files = Array.from(e.clipboardData?.files ?? [])
            if (!files.length) return false
            insertFiles(editor, files)
            return true
          },
          handleDrop: (view, e) => {
            const files = Array.from(e.dataTransfer?.files ?? [])
            if (!files.length) return false
            const pos = view.posAtCoords({ left: e.clientX, top: e.clientY })
            if (pos) editor.commands.setTextSelection(pos.pos)
            insertFiles(editor, files)
            return true
          },
        },
      }),
    ]
  },
})

/**
 * The whole schema: paragraphs, hard breaks, the Link mark, Images, Files.
 * No bold, italics, headings or lists exist, so pasted formatting has nowhere to go.
 */
export function baseExtensions(opts: { documentContent?: string; placeholder: (n: { node: { type: { name: string } }; pos: number }) => string }) {
  return [
    Document.extend({ content: opts.documentContent ?? 'block+' }),
    Paragraph,
    Text,
    HardBreak,
    UndoRedo,
    Link.configure({ autolink: true, linkOnPaste: true, openOnClick: false, defaultProtocol: 'https' }),
    Placeholder.configure({ placeholder: opts.placeholder, showOnlyCurrent: false, includeChildren: false }),
    AttachmentPaste,
  ]
}

// ---------- what would be stored ----------

export function storedShape(editor: Editor, title: string | null, body: JSONContent[]) {
  const ids = new Set<string>()
  editor.state.doc.descendants((n) => {
    if (n.attrs?.attachmentId) ids.add(n.attrs.attachmentId as string)
  })
  return {
    title: title?.trim() ? title.trim() : null,
    body,
    attachments: [...ids].map((id) => {
      const a = getAttachment(id)
      return a && { id, kind: a.kind, name: a.name, size: formatSize(a.size), type: a.type }
    }),
  }
}

// ---------- UI context: lightbox and action sheet ----------

export type SheetAction = { label: string; onClick: () => void; danger?: boolean }
type NoteUi = { editing: boolean; showLightbox: (url: string) => void; showSheet: (title: string, actions: SheetAction[]) => void }
const Ctx = createContext<NoteUi>({ editing: true, showLightbox: () => {}, showSheet: () => {} })
export const useNoteUi = () => useContext(Ctx)

export function NoteUiProvider({ editing, children }: { editing: boolean; children: ReactNode }) {
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [sheet, setSheet] = useState<{ title: string; actions: SheetAction[] } | null>(null)
  return (
    <Ctx.Provider value={{ editing, showLightbox: setLightbox, showSheet: (title, actions) => setSheet({ title, actions }) }}>
      {children}
      {lightbox && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black" onClick={() => setLightbox(null)}>
          <img src={lightbox} className="max-h-full max-w-full object-contain" />
          <span className="absolute right-4 top-4 rounded-full bg-white/20 px-3 py-1 text-sm text-white">Close</span>
        </div>
      )}
      {sheet && (
        <div className="fixed inset-0 z-[90] flex items-end bg-black/40" onClick={() => setSheet(null)}>
          <div className="w-full space-y-2 p-3 pb-6" onClick={(e) => e.stopPropagation()}>
            <div className="overflow-hidden rounded-2xl bg-white">
              <div className="truncate border-b px-4 py-2 text-center text-xs text-stone-500">{sheet.title}</div>
              {sheet.actions.map((a) => (
                <button
                  key={a.label}
                  className={`block w-full border-b px-4 py-3.5 text-center last:border-0 ${a.danger ? 'text-red-600' : 'text-sky-700'}`}
                  onClick={() => {
                    setSheet(null)
                    a.onClick()
                  }}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <button className="block w-full rounded-2xl bg-white py-3.5 font-semibold text-sky-700" onClick={() => setSheet(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </Ctx.Provider>
  )
}

/** Hidden file inputs. Photo picks Images; File picks anything and keeps it a File, even a photo. */
export function usePicker(onFiles: (files: File[], force?: Kind) => void) {
  const imgRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const inputs = (
    <>
      <input
        ref={imgRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []), 'image')
          e.target.value = ''
        }}
      />
      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []), 'file')
          e.target.value = ''
        }}
      />
    </>
  )
  return { pickImage: () => imgRef.current?.click(), pickFile: () => fileRef.current?.click(), inputs }
}

export type VariantProps = {
  onState: (s: unknown) => void
  onEditor: (e: Editor | null) => void
}
