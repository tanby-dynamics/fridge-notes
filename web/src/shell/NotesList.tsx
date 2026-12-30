// The notes list: the same content in the phone drawer and the wide-screen
// sidebar. Rows are in the server's order: Pinned notes first, each with a pin
// icon left of its date and a divider after the last, then the rest, newest
// created first. The Current note's row is highlighted. The search box above them filters the rows in
// place, and a matching row shows why it matched instead of its preview. An
// Archived note's row (shown with "Show archived notes") has the archive-box
// icon left of its date.
import { noteLabel, type NoteSummary, type SearchResult, type SnippetPart } from '@fridge-notes/shared'
import type { ReactNode } from 'react'
import { ArchiveIcon, PinIcon } from '../icons'
import { listTimeLabel } from '../note-label'

export interface NotesListProps {
  /** Every Note, or the search results while something is typed. */
  notes: Array<NoteSummary | SearchResult>
  /** `null` while the new Note is still being made: no row is highlighted. */
  currentId: number | null
  onOpen: (id: number) => void
  /** What's in the search box. */
  query: string
  onQueryChange: (query: string) => void
  /** A search ran and found nothing. */
  noMatches: boolean
  /** The app menu, left of the search box. */
  appMenu: ReactNode
}

export function NotesList({ notes, currentId, onOpen, query, onQueryChange, noMatches, appMenu }: NotesListProps) {
  return (
    <nav aria-label="Notes" className="flex h-full min-w-0 flex-col">
      <div className="flex items-center gap-2 border-b border-stone-200 p-3 dark:border-stone-800">
        {appMenu}
        <input
          type="search"
          aria-label="Search notes"
          placeholder="Search notes"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-base focus:border-sky-500 focus:bg-white focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:focus:bg-stone-900"
        />
      </div>
      {noMatches && <p className="px-4 py-6 text-center text-sm text-stone-500 dark:text-stone-400">No notes match</p>}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {notes.map((n, i) => {
          const current = n.id === currentId
          // The server sends the Pinned notes first: the divider goes between them and the rest.
          const lastPinned = n.pinned && notes[i + 1] !== undefined && !notes[i + 1]!.pinned
          return (
            <li key={n.id}>
              <button
                type="button"
                aria-current={current ? 'true' : undefined}
                className={`block w-full min-w-0 border-b border-stone-100 px-4 py-3 text-left hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-800 ${current ? 'bg-sky-50 hover:bg-sky-50 dark:bg-sky-950 dark:hover:bg-sky-950' : ''}`}
                onClick={() => onOpen(n.id)}
              >
                <div className="flex items-baseline gap-2">
                  <span data-testid="row-label" className="min-w-0 flex-1 truncate font-semibold">
                    {noteLabel(n)}
                  </span>
                  {n.pinned && (
                    <span role="img" aria-label="Pinned" title="Pinned" className="self-center">
                      <PinIcon className="h-4 w-4 shrink-0" />
                    </span>
                  )}
                  {n.archived && (
                    <span role="img" aria-label="Archived" title="Archived" className="self-center">
                      <ArchiveIcon className="h-4 w-4 shrink-0" />
                    </span>
                  )}
                  <time dateTime={n.createdAt} className="whitespace-nowrap text-xs text-stone-400 dark:text-stone-500">
                    {listTimeLabel(n.createdAt)}
                  </time>
                </div>
                <div className="truncate text-sm text-stone-500 dark:text-stone-400">
                  {'snippet' in n ? <Snippet parts={n.snippet} /> : n.preview || 'No text'}
                </div>
              </button>
              {lastPinned && <hr className="border-t-4 border-stone-200 dark:border-stone-700" />}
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
      <mark key={i} className="rounded-sm bg-amber-200 text-stone-800 dark:bg-amber-500/40 dark:text-amber-50">
        {p.text}
      </mark>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  )
}
