// The app's drawn icons, in the style of the Fridge Notes mark (public/mark.svg):
// flat shapes in its colours, with round-capped dark-green strokes that always
// sit on a light fill, so each icon reads the same in light and dark mode.
// They're decoration beside a text label, so screen readers skip them.
import type { ReactNode } from 'react'

/** The mark's colours (branding/mark.svg). */
const MINT = '#86CDB9'
const MINT_DARK = '#5FA693'
const INK = '#1B4A43'
const NOTE = '#FFD23F'
const MAGNET = '#E5412D'

export interface IconProps {
  className?: string
}

export type Icon = (props: IconProps) => ReactNode

function Svg({ className = 'h-5 w-5 shrink-0', children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  )
}

/** A page with its top-right corner folded over. */
const page = (
  <>
    <path fill={MINT} d="M6.5 2.5H14L19.5 8V19A2.5 2.5 0 0 1 17 21.5H6.5A2.5 2.5 0 0 1 4 19V5A2.5 2.5 0 0 1 6.5 2.5Z" />
    <path fill={MINT_DARK} d="M14 2.5L19.5 8H15.5A1.5 1.5 0 0 1 14 6.5Z" />
  </>
)

/** A yellow note on the fridge, tilted under its red magnet like the mark's, with a plus. */
export const NewNoteIcon: Icon = (props) => (
  <Svg {...props}>
    <g transform="rotate(7 12 13)">
      <rect x="4" y="5" width="16" height="16" rx="1.5" fill={NOTE} />
      <path d="M12 9.5V16.5M8.5 13H15.5" stroke={INK} strokeWidth="2.2" />
      <circle cx="12" cy="5" r="2.5" fill={MAGNET} />
    </g>
  </Svg>
)

/** A page with a paperclip. */
export const AttachmentsIcon: Icon = (props) => (
  <Svg {...props}>
    <rect x="4" y="2.5" width="16" height="19" rx="2.5" fill={MINT} />
    <path d="M13 9V6.5A1.75 1.75 0 0 1 16.5 6.5V14.5A3.75 3.75 0 0 1 9 14.5V9" stroke={INK} strokeWidth="1.8" />
  </Svg>
)

/** A clock face with its hands at ten to two: Versions kept over time. */
export const PreviousVersionsIcon: Icon = (props) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="9.5" fill={MINT} />
    <path d="M12 6.5V12L8.5 10" stroke={INK} strokeWidth="2" />
    <circle cx="12" cy="12" r="1.2" fill={MAGNET} />
  </Svg>
)

/** A page with an arrow down: saved out of the app. */
export const ExportPdfIcon: Icon = (props) => (
  <Svg {...props}>
    {page}
    <path d="M11.75 10.5V17M8.75 14L11.75 17L14.75 14" stroke={INK} strokeWidth="2" />
  </Svg>
)

/** An archive box: a lid over a box. */
const archiveBox = (
  <>
    <rect x="2.5" y="4" width="19" height="5" rx="1.5" fill={MINT_DARK} />
    <path fill={MINT} d="M4 9.5H20V18.5A2.5 2.5 0 0 1 17.5 21H6.5A2.5 2.5 0 0 1 4 18.5Z" />
  </>
)

/** The archive box with a handle slot: put away. */
export const ArchiveIcon: Icon = (props) => (
  <Svg {...props}>
    {archiveBox}
    <path d="M9.5 13H14.5" stroke={INK} strokeWidth="2" />
  </Svg>
)

/** The archive box, with an arrow up out of it: taken back out. */
export const UnarchiveIcon: Icon = (props) => (
  <Svg {...props}>
    {archiveBox}
    <path d="M12 18.5V12.5M9.5 15L12 12.5L14.5 15" stroke={INK} strokeWidth="2" />
  </Svg>
)

/** A red push pin, tilted, on a mint disc. */
const pushPin = (
  <>
    <circle cx="12" cy="12" r="9.5" fill={MINT} />
    <g transform="rotate(40 12 12)">
      <path d="M12 14.5V20" stroke={INK} strokeWidth="1.8" />
      <rect x="7" y="12" width="10" height="2.5" rx="1.25" fill={MAGNET} />
      <path fill={MAGNET} d="M9.5 6H14.5L15.5 12H8.5Z" />
      <rect x="8.5" y="4" width="7" height="2.5" rx="1.25" fill={MAGNET} />
    </g>
  </>
)

/** The push pin: kept at the top of the notes list. */
export const PinIcon: Icon = (props) => <Svg {...props}>{pushPin}</Svg>

/** The push pin, struck through: back among the other Notes. */
export const UnpinIcon: Icon = (props) => (
  <Svg {...props}>
    {pushPin}
    <path d="M6 6L18 18" stroke={INK} strokeWidth="2" />
  </Svg>
)

/** A bin, in the magnet's red. */
export const DeleteIcon: Icon = (props) => (
  <Svg {...props}>
    <path d="M9.5 5.5V4A1.5 1.5 0 0 1 11 2.5H13A1.5 1.5 0 0 1 14.5 4V5.5" stroke={MAGNET} strokeWidth="1.8" />
    <rect x="4" y="5" width="16" height="3" rx="1.5" fill={MAGNET} />
    <path fill={MAGNET} d="M6 9.5H18L17.1 19.7A2 2 0 0 1 15.1 21.5H8.9A2 2 0 0 1 6.9 19.7Z" />
    <path d="M10 12.5V18.5M14 12.5V18.5" stroke="#FFFFFF" strokeWidth="1.6" />
  </Svg>
)

/** A plus on a rounded tile: add something to the Note. */
export const InsertIcon: Icon = (props) => (
  <Svg {...props}>
    <rect x="3" y="3" width="18" height="18" rx="4" fill={MINT} />
    <path d="M12 7.5V16.5M7.5 12H16.5" stroke={INK} strokeWidth="2.2" />
  </Svg>
)

/** A camera, its lens in the note's yellow. */
export const CameraIcon: Icon = (props) => (
  <Svg {...props}>
    <path fill={MINT_DARK} d="M8 7.5L9.6 4.8A1 1 0 0 1 10.5 4.3H13.5A1 1 0 0 1 14.4 4.8L16 7.5Z" />
    <rect x="2.5" y="7" width="19" height="13.5" rx="3" fill={MINT} />
    <circle cx="12" cy="13.75" r="3.75" fill={NOTE} stroke={INK} strokeWidth="2" />
    <circle cx="18" cy="10" r="1.1" fill={MAGNET} />
  </Svg>
)

/** A picture: hills under a yellow sun. */
export const ImageIcon: Icon = (props) => (
  <Svg {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" fill={MINT} />
    <circle cx="16" cy="9" r="2" fill={NOTE} />
    <path fill={INK} d="M3 16.5L8.5 10.75L13 15.5L15.5 13L21 17.5A2.5 2.5 0 0 1 18.5 20H5.5A2.5 2.5 0 0 1 3 17.5Z" />
  </Svg>
)

/** A page with lines of text. */
export const FileIcon: Icon = (props) => (
  <Svg {...props}>
    {page}
    <path d="M7.5 12H15.5M7.5 15.5H15.5M7.5 19H12" stroke={INK} strokeWidth="1.8" />
  </Svg>
)
