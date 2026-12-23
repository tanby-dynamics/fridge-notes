import { useEffect, useMemo, useState } from 'react'
import { getCurrentNote, getNote, saveNote, type Note } from './api/notes'
import { createAutosaver } from './editor/autosave'
import { ChangedElsewhereBanner } from './editor/ChangedElsewhereBanner'
import { useChangedElsewhere } from './editor/changed-elsewhere'
import { NoteEditor } from './editor/NoteEditor'
import { creationDateLabel, noteLabel } from './note-label'
import type { NoteText } from './note-text/convert'

export function App() {
  const [note, setNote] = useState<Note | null>(null)
  // Bumped on Reload, so the editor starts again from the server's copy.
  const [loads, setLoads] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getCurrentNote().then(setNote, (err: unknown) => setError(String(err)))
  }, [])

  const replace = (fresh: Note) => {
    setNote(fresh)
    setLoads((n) => n + 1)
  }

  if (error) return <p className="p-4 text-red-700">Couldn’t load the note: {error}</p>
  if (!note) return null
  return <CurrentNote key={`${note.id}:${loads}`} note={note} onReloaded={replace} />
}

function CurrentNote({ note, onReloaded }: { note: Note; onReloaded: (fresh: Note) => void }) {
  const [text, setText] = useState<NoteText>({ title: note.title, body: note.body })
  const [reloading, setReloading] = useState(false)
  const { stale, watch } = useChangedElsewhere(note)

  const autosaver = useMemo(
    () => createAutosaver((t: NoteText) => watch.save(() => saveNote(note.id, t))),
    [note.id, watch],
  )

  useEffect(() => {
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => {
      if (autosaver.pending) void autosaver.flush()
    }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      autosaver.dispose()
    }
  }, [autosaver])

  const onChange = (t: NoteText) => {
    setText(t)
    autosaver.change(t)
  }

  // Reload takes the server's copy: unsaved typing here is dropped, not saved over it.
  const reload = async () => {
    setReloading(true)
    try {
      await autosaver.discard()
      onReloaded(await getNote(note.id))
    } catch (err) {
      console.error('reload failed', err)
      setReloading(false)
    }
  }

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-40 border-b border-stone-200 bg-stone-50/95 backdrop-blur">
        <div className="flex items-center gap-1 px-2 py-1.5">
          <span data-testid="note-label" className="min-w-0 flex-1 truncate px-1 py-2 text-sm text-stone-500">
            {noteLabel({ title: text.title, createdAt: note.createdAt })}
          </span>
        </div>
        {stale && <ChangedElsewhereBanner onReload={() => void reload()} reloading={reloading} />}
      </header>
      <main className="mx-auto max-w-prose px-4 pb-40 pt-6">
        <NoteEditor
          initial={{ title: note.title, body: note.body }}
          untitledLabel={creationDateLabel(note.createdAt)}
          onChange={onChange}
        />
      </main>
    </div>
  )
}