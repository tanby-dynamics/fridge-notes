// PROTOTYPE (wayfinder: "Prototype the app shell: notes list, search and ellipsis menu").
// Three shells around the chosen editor look, on one throwaway route, chosen with ?variant=A|B|C.
// Notes live in memory and are shared across variants, so a delete in one shows in the others.
// The "State" button shows the notes in list order, the Current note, and a sort toggle (newest by edited or created).
import { useState } from 'react'
import { PrototypeSwitcher, useVariantParam } from '../PrototypeSwitcher'
import { labelOf, useNotes } from './shared'
import { VariantA } from './VariantA'
import { VariantB } from './VariantB'
import { VariantC } from './VariantC'

const VARIANTS = {
  A: { label: 'Drawer', Component: VariantA },
  B: { label: 'Thumb bar', Component: VariantB },
  C: { label: 'Two screens', Component: VariantC },
} as const
type Key = keyof typeof VARIANTS
const KEYS = Object.keys(VARIANTS) as Key[]

export function AppShellPrototype() {
  const [variant, setVariant] = useVariantParam(KEYS)
  const [showState, setShowState] = useState(false)
  const store = useNotes()
  const { Component } = VARIANTS[variant as Key]

  return (
    <>
      <Component key={variant} store={store} />

      {showState && (
        <div className="fixed inset-x-0 top-0 z-[95] max-h-[70vh] overflow-y-auto bg-stone-900 p-3 text-xs text-stone-100 shadow-2xl">
          <div className="mb-2 flex items-center gap-2">
            <span className="flex-1 font-semibold">{store.notes.length} notes, newest first by</span>
            {(['edited', 'created'] as const).map((k) => (
              <button key={k} className={`rounded px-2 py-1 ${store.sort === k ? 'bg-amber-500 font-semibold text-black' : 'bg-stone-700'}`} onClick={() => store.setSort(k)}>
                {k}
              </button>
            ))}
            <button className="rounded bg-stone-700 px-2 py-1" onClick={() => setShowState(false)}>Close</button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-5">
            {store.notes.map((n) => (
              <li key={n.id} className={n.id === store.current.id ? 'font-bold text-amber-300' : ''}>
                {labelOf(n)} {n.id === store.current.id && '← Current note'}
              </li>
            ))}
          </ol>
        </div>
      )}

      <PrototypeSwitcher
        variants={KEYS}
        current={variant}
        labels={Object.fromEntries(KEYS.map((k) => [k, VARIANTS[k].label]))}
        onChange={setVariant}
        top={variant === 'B' /* B's own toolbar owns the bottom edge */}
        extra={
          <button className="rounded-full bg-white/20 px-3 py-1.5 font-semibold" onClick={() => setShowState((v) => !v)}>
            State
          </button>
        }
      />
    </>
  )
}
