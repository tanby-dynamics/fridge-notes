// The notes list: the same content in the phone drawer and the wide-screen
// sidebar. Rows are newest created first (the server's order); the Current
// note's row is highlighted.
import type { NoteSummary } from '../api/notes'
import { listTimeLabel, noteLabel } from '../note-label'

export interface NotesListProps {
  notes: NoteSummary[]
  /** `null` while ✎ New's Note is still being made: no row is highlighted. */
  currentId: number | null
  onOpen: (id: number) => void
}

export function NotesList({ notes, currentId, onOpen }: NotesListProps) {
  return (
    <nav aria-label="Notes" className="flex h-full min-w-0 flex-col">
      {/* The search box (#25) goes here, above the rows. */}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {notes.map((n) => {
          const current = n.id === currentId
          return (
            <li key={n.id}>
              <button
                type="button"
                aria-current={current ? 'true' : undefined}
                className={`block w-full min-w-0 border-b border-stone-100 px-4 py-3 text-left hover:bg-stone-50 ${current ? 'bg-sky-50 hover:bg-sky-50' : ''}`}
                onClick={() => onOpen(n.id)}
              >
                <div className="flex items-baseline gap-2">
                  <span data-testid="row-label" className="min-w-0 flex-1 truncate font-semibold">
                    {noteLabel(n)}
                  </span>
                  <time dateTime={n.createdAt} className="whitespace-nowrap text-xs text-stone-400">
                    {listTimeLabel(n.createdAt)}
                  </time>
                </div>
                <div className="truncate text-sm text-stone-500">{n.preview || 'No text'}</div>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
