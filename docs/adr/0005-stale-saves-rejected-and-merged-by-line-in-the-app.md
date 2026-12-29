# Stale saves are rejected and merged by line in the app

Saving used to replace the whole Note, so the last write won. If two people added to a shopping list at the same moment, one person's items could be wiped out, and the "changed elsewhere" banner only said so after it had happened. Now every save names the revision it was based on, and the server turns down a save based on an old revision. The app then does a three-way merge, line by line, of its own text, the server's current text and the base text it last saw, and saves the result. It asks the person only about a Clash, where both sides changed the same line. Two people adding lines in the same place is not a Clash: both sets of lines are kept. The Title counts as one more line.

The merge happens when a save is turned down and when the window gets focus. The app still doesn't poll and has no real-time sync. Unsaved text is kept in the browser until a save succeeds. That covers a save sent as the tab closed, which is turned down when nobody is left to merge it, and it also covers a tab closed while the server was down.

## Consequences

- Each save carries a `saveId`. The server keeps every one that went through, until its Note is deleted. A save sent as the tab closes never sees its answer, so its stored text could otherwise be merged a second time and bring back lines deleted since. The table is never pruned on purpose: a cut-off would bring that bug back for any text left waiting longer than it.
- Unsaved text is kept by Note id, so Note ids are never reused (`AUTOINCREMENT`, migration 10). Otherwise text kept for a deleted Note could be merged into a new Note that took its id, with no word that the Note it was typed in had gone.
- Tabs on one Device take turns at each other's unsaved text through Web Locks, which browsers offer only over HTTPS or `localhost`. Over plain HTTP a tab asks the other tabs on a BroadcastChannel instead. A tab the browser has frozen in the background can't answer, so its text can be merged by another tab and then saved again when it wakes, repeating lines. We accept that and recommend HTTPS in the README, rather than have every tab check its stored text again before each save.
- A Clash found after the Note was left (the final save on switching Notes, or a new Note left before the server made it) is settled as Keep both without asking, the same as closing the dialog.

## Considered Options

- **Last write wins, with a banner afterwards.** This is the v1 behaviour, and the one we dropped. It quietly loses edits in the most common case: two people adding to one list.
- **Real-time sync (Yjs, Automerge, ProseMirror collab).** This would avoid Clashes almost entirely. It needs a live connection to every open Device, a new storage model and a much bigger dependency, which is too much for a homelab app where editing at the same moment is rare.
- **Merge on the server.** Saves sent as a tab closes would merge even with no page left to handle a refusal. But either every save carries its base text, which halves what fits in a `keepalive` request, or the server keeps a history of revisions. Also, a Clash still has to go back to the app to be resolved. Storing unsaved text locally closes the gap at the tab-closing save more cheaply.
- **Locking a Note while someone edits it.** We rejected this because a lock left behind by a sleeping laptop or a closed tab would shut everyone else out of the Note.
