# Stage 4.9 — Usability and Reliability

Start from the Stage 4.8 merge at `3a52e32`. Make it easier to return to an unfinished edit, understand a conflict and recover safely from a failed read. Keep the existing local storage, study, evidence and game rules.

## Return to a draft

- Show the open Work editor and any edited River Reach layout above the current view. **Resume Work draft** opens the relevant section and focuses an enabled field. **Resume layout draft** returns to the placement list. Work stays usable without opening World.
- When reloading or replacing saved records would discard both drafts, list both in a single confirmation. Start on **Keep editing**. Escape keeps the drafts. Clear them only after a successful reload or replacement. Switching objectives, opening another editor or cancelling an edit should warn only about the draft that would be lost.
- Leave an unfinished smaller entry visible when choosing another way to start. Finish or cancel it before opening a checkpoint. A smaller entry used for this visit still expires when leaving the saved action. It creates no durable record.
- Keep keyboard focus inside shared dialogs even when all actions are busy, a row disappears or a final page of history receives focus. Respect text composition and keyboard events already handled by a child control.
- Request a window unload warning while a tracked draft has unsaved changes. The host controls whether it displays a prompt. There is no autosave, crash recovery for drafts or promise of a prompt on forced exit.

## Check the saved record

1. After a conflict or lost connection in an existing project, objective or next-action editor, offer **Check saved version**. Read the saved workspace without resubmitting the edit.
2. If the saved inputs are still the same, keep the draft and allow another explicit save. If the original was removed or changed, keep the text available to copy and block the overwrite. A matching revision alone is insufficient.
3. If a refresh changes the focus or underlying records for an open progress or study draft, identify the original context and prevent submission against the new one. Preserve the draft's choices while showing current cues, study history and reports. Keep schedule edits, study configuration and lifecycle decisions separate and individually discardable.
4. Require a layout decision before locally starting or resuming a study. If another window starts a study, withhold the strategic view and its shortcut. Retain the edited layout in memory until it can be reviewed again or the user explicitly discards it.

## Review a province

- Show projections only for the current preview. **Retry preview** requests another calculation. Pending or failed previews cannot authorize a save.
- After a conflicting chapter refresh, keep the proposed placements readable and disable saving. **Discard layout preview** returns to the saved province. Avoid replacing a layout draft through construction or route controls.
- Invalidate a construction or ending confirmation if the reviewed chapter changes. Require fresh review after a failed read during confirmation.
- Distinguish a failed command from a failed reload after a confirmed command. **Reload province** reads the saved province without another command. Preserve exact-request retry for applicable command failures.

## Verification and limits

Use synthetic records to test delayed replies, competing writes, navigation, focus and recovery. Exercise the installed Windows app in an isolated profile, including narrow windows, offline restart, migrations and restore failures. See [ADR-0013](../decisions/ADR-0013-draft-safety.md) and the [verification report](../implementation/STAGE_4_9_VERIFICATION.md).

Keep database v10 and complete interchange v9. Preserve prior recovery points, evidence authority, opportunity assignments, the fixed restoration scene, Build Credits and the first Chronicle ending. This work adds no new chapter, integration, telemetry, study enrollment or installation upgrade.
