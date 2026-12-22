// PROTOTYPE (wayfinder ticket #3): three variants of the note editor on one throwaway route, chosen with ?variant=A|B|C.
// The "State" button shows exactly what would be stored (Title separate from the body), so you can check
// that pasted formatting is stripped.
import { useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { PrototypeSwitcher, useVariantParam } from '../PrototypeSwitcher'
import { VariantA } from './VariantA'
import { VariantB } from './VariantB'
import { VariantC } from './VariantC'

const VARIANTS = {
  A: { label: 'One document', Component: VariantA },
  B: { label: 'Read, then edit', Component: VariantB },
  C: { label: 'First line is the Title', Component: VariantC },
} as const
type Key = keyof typeof VARIANTS
const KEYS = Object.keys(VARIANTS) as Key[]

const FORMATTED_HTML = `<h1>Shopping</h1>
<p><b>Bold</b>, <i>italic</i>, <u>underlined</u>, <span style="color:red;font-size:30px">big red</span>, <code>code</code> and <a href="https://example.org/recipe">a link</a>.</p>
<ul><li>eggs</li><li>milk</li></ul>
<blockquote>a quote</blockquote>
<table><tr><td>cell 1</td><td>cell 2</td></tr></table>
<img src="https://example.org/web-image.jpg" alt="an image from a web page">
<p>Bare URL: https://example.com/pasted</p>`

export function NoteEditorPrototype() {
  const [variant, setVariant] = useVariantParam(KEYS)
  const [stateJson, setStateJson] = useState('')
  const [showState, setShowState] = useState(false)
  const editorRef = useRef<Editor | null>(null)
  const { Component } = VARIANTS[variant as Key]

  return (
    <>
      <Component
        key={variant}
        onState={(s) => setStateJson(JSON.stringify(s, null, 2))}
        onEditor={(e) => { editorRef.current = e }}
      />

      {showState && (
        <div className="fixed inset-x-0 top-0 z-[95] flex max-h-[70vh] flex-col bg-stone-900 text-stone-100 shadow-2xl">
          <div className="flex items-center gap-2 border-b border-stone-700 px-3 py-2 text-xs">
            <span className="flex-1 font-semibold">What would be stored ({variant})</span>
            <button
              className="rounded bg-amber-500 px-2 py-1 font-semibold text-black"
              onClick={() => {
                const ed = editorRef.current
                if (!ed) return
                if (!ed.isEditable) return alert('Tap Edit first')
                ed.commands.focus('end')
                ed.view.pasteHTML(FORMATTED_HTML)
              }}
            >
              Paste formatted HTML at end
            </button>
            <button className="rounded bg-stone-700 px-2 py-1" onClick={() => setShowState(false)}>
              Close
            </button>
          </div>
          <pre className="overflow-auto whitespace-pre-wrap break-all p-3 text-[11px] leading-snug">{stateJson}</pre>
        </div>
      )}

      <PrototypeSwitcher
        variants={KEYS}
        current={variant}
        labels={Object.fromEntries(KEYS.map((k) => [k, VARIANTS[k].label]))}
        onChange={setVariant}
        extra={
          <button className="rounded-full bg-white/20 px-3 py-1.5 font-semibold" onClick={() => setShowState((v) => !v)}>
            State
          </button>
        }
      />
    </>
  )
}
