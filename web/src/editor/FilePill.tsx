// How a File looks in a Note: a pill with its extension badge, name and size.
// The editor's File node, its upload placeholder, the Attachments and links
// sheet and the PDF export all draw it from here, so they can't drift.
import { extLabel, formatSize } from './file-labels'

/** A File's pill as it is now: shown, selected in the editor, uploading, or failed to upload. */
export type FilePillState = 'shown' | 'selected' | 'uploading' | 'failed'

const STATE_CLASSES: Record<FilePillState, string> = {
  shown: 'border-stone-300 bg-stone-100 dark:border-stone-700 dark:bg-stone-800',
  selected: 'border-sky-500 bg-sky-50 ring-2 ring-sky-500 dark:bg-sky-950',
  uploading: 'border-stone-300 bg-stone-50 text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400',
  failed: 'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200',
}

/** The pill's own classes. */
export const filePillClass = (state: FilePillState = 'shown'): string =>
  `mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 align-baseline text-sm ${STATE_CLASSES[state]}`

/**
 * What's inside the pill. `size` is left out when the File isn't known.
 * `fill` lets the name take the row's spare width, as in the sheet's list.
 */
export function FilePillLabel({ name, size, fill = false }: { name: string; size?: number; fill?: boolean }) {
  return (
    <>
      <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white dark:bg-stone-500 dark:text-stone-950">{extLabel(name)}</span>
      <span className={`truncate ${fill ? 'min-w-0 flex-1' : ''}`}>{name}</span>
      {size !== undefined && <span className="whitespace-nowrap text-stone-500 dark:text-stone-400">{formatSize(size)}</span>}
    </>
  )
}
