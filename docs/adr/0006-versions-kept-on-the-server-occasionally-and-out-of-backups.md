# Versions are kept on the server now and then, and left out of Backups

Anyone on the network can change any Note, so a Note's Title and text can be rewritten or cleared from another Device, with no way to get them back. So the server keeps Versions of each Note. Every Device sees the same ones, and they go when the Note is deleted. A Version is kept when a save arrives after 10 minutes without one, at least every 30 minutes during continuous editing, just before a Restore replaces the Note, and on every Revert. A Version identical to the one before it is not kept, and neither is an empty Note, one with no Title and no text, since there'd be nothing to get back. A Version that was due but not kept for either reason still starts the 30 minutes again, so the save after it doesn't keep half-typed text. Older Versions are thinned: all of them are kept for a day, then one a day for a month, then one a week. Days are UTC calendar days and weeks start on Monday, like every time the server keeps. Keeping a Version thins that Note's Versions, and a sweep at startup and every hour after thins every Note's, Archived notes' included, so a Note no one edits any more is thinned too. Revert is an ordinary save from the app, based on the current revision, so the rules in ADR 0005 still protect anyone typing in the Note at the same moment.

ADR 0005 turned down keeping every revision on the server. That was as a way to merge saves, and it still stands: Versions play no part in merging, and the merge still uses only the base text the app last saw.

## Consequences

- Backups do not include Versions, and backup format version 1 is unchanged. A restored Note starts with no Versions.
- A Restore that replaces a Note in place deletes that Note's Attachments. The Version kept just before it then refers to Attachments that no longer exist, so those references show as plain text, and they come back as plain text after a Revert. We accept that, because a Restore replacing a Note in place is rare.
- Versions are not searched, so a Note never turns up for words it no longer contains.

## Considered Options

- **A Version for every save.** Autosave runs about every second while someone types, so this would store hundreds of near-identical copies for each editing session.
- **Versions kept in each browser.** That would have no new storage on the server, but one Device couldn't get back what another Device's edit replaced, and that is the main reason for having Versions.
- **Versions in Backups.** That would mean a new backup format version and rules for merging Versions on Restore, for Versions that are mostly only useful in the short term.
