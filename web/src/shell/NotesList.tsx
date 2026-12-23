// The notes list: the same content in the phone drawer and the wide-screen
// sidebar. Rows are newest created first (the server's order); the Current
// note's row is highlighted. The search box above them filters the rows in
// place, and a matching row shows why it matched instead of its preview.
import type { NoteSummary, SearchResult, SnippetPart } from '../api/notes'
import { noteLabel } from '@fridge-notes/shared'
import { listTimeLabel } from '../note-label'

export interface NotesListProps {
  /** Every Note, or the search results while something is typed. */
  notes: Array<NoteSummary | SearchResult>
  /** `null` while ✎ New's Note is still being made: no row is highlighted. */
  currentId: number | null
  onOpen: (id: number) => void
  /** What's in the search box. */
  query: string
  onQueryChange: (query: string) => void
  /** A search ran and found nothing. */
  noMatches: boolean
}

export function NotesList({ notes, currentId, onOpen, query, onQueryChange, noMatches }: NotesListProps) {
  return (
    <nav aria-label="Notes" className="flex h-full min-w-0 flex-col">
      <div className="border-b border-stone-200 p-3">
        <input
          type="search"
          aria-label="Search notes"
          placeholder="Search notes"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="w-full rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-base focus:border-sky-500 focus:bg-white focus:outline-none"
        />
      </div>
      {noMatches && <p className="px-4 py-6 text-center text-sm text-stone-500">No notes match</p>}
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
                <div className="truncate text-sm text-stone-500">
                  {'snippet' in n ? <Snippet parts={n.snippet} /> : n.preview || 'No text'}
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function Snippet({ parts }: { parts: SnippetPart[] }) {
  return parts.map((p, i) =>
    p.match ? (
      <mark key={i} className="rounded-sm bg-amber-200 text-stone-800">
        {p.text}
      </mark>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  )
}
