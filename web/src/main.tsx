/// <reference types="vite/client" />
// PROTOTYPE entry: /images mounts the image presentation prototype, /editor mounts the note editor prototype (wayfinder ticket "Prototype the note editor"),
// anything else mounts the app shell prototype.
import { createRoot } from 'react-dom/client'
import './index.css'
import { NoteEditorPrototype } from './prototype/note-editor/NoteEditorPrototype'
import { AppShellPrototype } from './prototype/app-shell/AppShellPrototype'
import { ImagePresentationPrototype } from './prototype/image-presentation/ImagePresentationPrototype'

createRoot(document.getElementById('root')!).render(
  location.pathname.startsWith('/images') ? <ImagePresentationPrototype /> : location.pathname.startsWith('/editor') ? <NoteEditorPrototype /> : <AppShellPrototype />,
)