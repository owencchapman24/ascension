# ADR-0013 — Draft safety and recovery after a conflict

**Status** Accepted for [Stage 4.9](../specs/STAGE_4_9.md)

## Context

Work and World can each have an unfinished edit. A cue, another window or a recovery operation can change saved records while an editor is hidden. Replacing the form on refresh loses text. Retrying a confirmed command because the following read failed can repeat an action the user already took.

## Decision

Keep drafts and their original inputs in the current window. Use the saved workspace for navigation and live activity. Preserve the original editor when a refresh changes its context.

- Compare existing Work records by identity and content, including the saved action, current flow step and note where applicable. For an objective, check the project and criterion lock as well. After a failed write, a version check only reads. A later save uses the current generation and still requires backend validation.
- For progress and study forms, retain a reference to the workspace at the start of editing. When the generation changes, compare the inputs the form depends on. Standalone cue delivery does not invalidate the form. A conflicting form stays available for copying or disposal. Current cue delivery continues to use live records.
- Associate a layout, spend confirmation, ending confirmation or failed command with the chapter reviewed. Compare the chapter contents on refresh. Associate a projection with that chapter and the proposed placements. Ignore obsolete replies and clear the write retry after acknowledgement, before loading the updated view.
- Keep navigation and discard decisions in the interface. Rust remains responsible for identity, validation, atomicity, replay protection and the stored generation or chapter revision. No frontend comparison grants permission to write.

## Consequences

A read can recover the display without changing evidence, study records, the ledger or World. An unrelated refresh can leave a form usable. A conflicting edit may require manual reconciliation, including when a restored record has reused a revision. The interface does not merge text or layouts automatically.

Keeping the original workspace while editing may retain an older in-memory snapshot until the form closes. Drafts never enter exports, recovery copies or a second storage location. A host may ignore an unload warning, and unsaved edits can be lost if the process exits.
