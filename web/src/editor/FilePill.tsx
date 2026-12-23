// How a File looks in a Note: a pill with its extension badge, name and size.
// The editor's File node and the PDF export both draw it, so they can't drift.
import { extLabel, formatSize } from './file-labels'

/** The pill's own classes; `selected` rings it, as the editor does for a selected File. */
export const filePillClass = (selected = false): string =>
  `mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 align-baseline text-sm ${
    selected ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-500' : 'border-stone-300 bg-stone-100'
  }`

/** What's inside the pill. `size` is left out when the File isn't known. */
export function FilePillLabel({ name, size }: { name: string; size?: number }) {
  return (
    <>
      <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white">{extLabel(name)}</span>
      <span className="truncate">{name}</span>
      {size !== undefined && <span className="whitespace-nowrap text-stone-500">{formatSize(size)}</span>}
    </>
  )
}
