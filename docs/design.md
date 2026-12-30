# Design

## App menu

The app menu (the app icon left of the search box) has two toggle switches, "Show archived notes" and, below it after a separator, Dark mode. After another separator, "Backup/Restore" closes the menu (and, on a phone, the drawer) and opens the Backup/Restore dialog, which slides up like the Attachments and links sheet and closes on Escape, a backdrop tap or Close. It ends with links to the website, <https://fridgenotes.tanbydynamics.co> (`site/`), and to GitHub Issues for support. Both switches are `menuitemcheckbox` items drawn as the same switch (`ToggleSwitch` in `web/src/shell/AppMenu.tsx`); flipping one leaves the menu open, so the change shows behind it. A link, an outside tap and Escape close the menu.

The Backup/Restore dialog has two sections. Backup's "Download backup" is a link that saves the zip. Restore has a "Backup file" picker that accepts `.zip`, a mode choice, and a Restore button, enabled once a file is chosen. The mode choice is a radio group, "Notes that match", with one option per mode in `RESTORE_MODES` (`shared/src/api.ts`), each a name with a one-line description under it (`MODE_LABELS` in `web/src/shell/BackupRestoreDialog.tsx`): Keep existing, selected each time the dialog opens, skips Duplicates; Replace if newer replaces the matching Note in place with its Duplicate when that was saved more recently, and otherwise skips it; Keep both adds them as well; Replace everything deletes every Note first. The choice is disabled while a Restore runs. With Replace everything, Restore first counts every Note, Archived notes included, and opens a "Replace everything?" confirmation over the dialog, built like "Delete this note?": a "Download a backup first" link that saves a Backup as "Download backup" does, Cancel (or Escape) back to the dialog with nothing changed, and a red "Delete 42 notes and restore" button that starts the Restore. A backdrop tap doesn't close it. Once a Replace everything Restore is done, this Device shows the Latest edited note, as after a Delete. While a Restore runs, a progress bar shows how much of the Backup has been sent, "Sending the backup… 40%", and then, once it's all sent, runs indeterminate with "Restoring…"; meanwhile Close is disabled and Escape and a backdrop tap do nothing, so the dialog can't be closed. It ends with a `role="status"` line, "Restored: 3 added, 0 replaced, 0 skipped", or a red `role="alert"` line starting "Couldn’t restore:" with the server's message. The notes list refreshes behind it.

"Show archived notes" puts Archived notes back into the notes list and search results, in the usual creation-date order, each row with the ⋯ menu's archive-box icon left of its date. It isn't remembered: it's off on every page load.

## Previous versions

"Previous versions" in the ⋯ menu comes after "Attachments and links", on every Note, Archived notes included, and is never hidden or disabled. It saves any pending typing, then opens a sheet built like the Attachments and links sheet, headed "Previous versions of “Shopping”", that closes on Done, Escape or a backdrop tap. It lists the Note's Versions newest first, each labelled with when it was kept: "Today 14:05" for today, otherwise the day, "3 Dec", with the year when it isn't this year (`keptTimeLabel` in `web/src/note-label.ts`). With none kept yet it says "No previous versions yet. They’re kept now and then while you edit."

Tapping a Version opens it in the same sheet, headed with when it was kept, with Back to return to the list. It's read-only and compared with the Note's current Title and text in one column on every screen size (`VersionComparison`): lines a Revert would bring back are highlighted in amber, lines it would remove stay where they are, struck through and faded, and a different Title is marked the same way. Images and Files show as in the editor, and a reference to an Attachment that no longer exists shows as plain text. A Version that matches the current Title and text says "Same as now".

## Dark mode

Until the Dark mode toggle is first used, the app follows the device's setting. Each browser keeps its own choice in `localStorage`; it isn't stored on the server. `web/src/theme.ts` puts a `dark` class on `<html>`, and Tailwind's `dark:` variant follows that class, not the device setting directly. So every colour class in the app needs a `dark:` counterpart beside it: white surfaces become `stone-900`, the page `stone-950`, and text and borders move to the other end of the stone scale. PDF exports never get the class, so they always print light.

## Font

The logo lettering is set in [Fredoka](https://fonts.google.com/specimen/Fredoka), SemiBold (600), with letter spacing of about -0.01em.

- **In the logo:** the lettering in `branding/logo.svg` and `branding/logo-dark.svg` is converted to outlines, so the font doesn't need to be installed to display it.
- **For other text:** to match the logo, such as in app headings, use Fredoka at weight 600 with the same letter spacing. The app bundles it through `@fontsource/fredoka`, and its `heading` utility (`web/src/index.css`) sets it.
- **Licence:** SIL Open Font License 1.1, which allows commercial use and bundling with the app. Include the licence text if you bundle the font files: the app ships it as `web/public/fonts/Fredoka-OFL.txt`.
