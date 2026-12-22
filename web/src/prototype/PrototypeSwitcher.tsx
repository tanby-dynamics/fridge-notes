// PROTOTYPE: floating variant switcher shared by throwaway UI prototypes. Never ships (DEV only).
import { useEffect, useState, type ReactNode } from 'react'

export function useVariantParam(keys: string[]): [string, (k: string) => void] {
  const read = () => {
    const v = new URLSearchParams(location.search).get('variant')
    return v && keys.includes(v) ? v : keys[0]
  }
  const [variant, setVariant] = useState(read)
  useEffect(() => {
    const onPop = () => setVariant(read())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])
  const set = (k: string) => {
    const url = new URL(location.href)
    url.searchParams.set('variant', k)
    history.replaceState(null, '', url)
    setVariant(k)
  }
  return [variant, set]
}

export function PrototypeSwitcher(props: {
  variants: string[]
  current: string
  labels: Record<string, string>
  onChange: (k: string) => void
  extra?: ReactNode
  top?: boolean
}) {
  const { variants, current, labels, onChange, extra, top } = props
  const i = variants.indexOf(current)
  const go = (d: number) => onChange(variants[(i + d + variants.length) % variants.length])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable="true"]')) return
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  if (!import.meta.env.DEV) return null
  return (
    <div className={`fixed ${top ? 'top-3' : 'bottom-3'} left-1/2 z-[100] flex -translate-x-1/2 items-center gap-1 rounded-full bg-fuchsia-700 px-1 py-1 text-xs text-white shadow-xl ring-2 ring-white`}>
      <button className="rounded-full px-3 py-1.5 hover:bg-white/20" onClick={() => go(-1)}>
        ←
      </button>
      <span className="whitespace-nowrap px-1 font-semibold">
        {current} ({labels[current]})
      </span>
      <button className="rounded-full px-3 py-1.5 hover:bg-white/20" onClick={() => go(1)}>
        →
      </button>
      {extra}
    </div>
  )
}
