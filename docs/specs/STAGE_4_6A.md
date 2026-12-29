# Stage 4.6A — Quick Capture and Inbox

## Work first

A person can save a thought without a project, choose what to do with it later, and resume the action already on screen. Quick capture opens from Work or **Ctrl+Shift+Space** in the app. The shortcut yields to editors, composition, dialogs and busy operations. Focus enters a single-line field. Enter submits and Escape cancels. A dirty draft requires an explicit discard decision.

Show a save confirmation only after the native commit. Keep the entered text on errors. A lost reply leaves the original create or promotion request available for exact retry. A definite stale-generation rejection allows an explicit refresh and review before resubmitting. The app keeps drafts in memory while the editor is open. An unsaved draft cannot be recovered from a crashed renderer.

## Review

Inbox shows unprocessed items by default. Search checks the current and original wording across the selected filter, ignoring case. Newest captures appear first with a stable identity tie-breaker. Results load in groups of 25. Search and filtering are local reads. There are no deadlines, penalties or mandatory reviews.

| Action | Effect |
| --- | --- |
| Edit | Change the current text and retain the original wording. |
| Mark done / Reopen | Set or clear ordinary completion. |
| Archive / Restore | Hide or restore the item without changing completion, its current text or its destination. Archived items must be restored before editing. |
| Link / Unlink | Associate an existing objective or remove its association. The objective keeps its focus, action, notes, criterion and status. |
| Promote | Create one new active objective in an existing project from an open, unlinked item. Preserve the destination permanently. |

A completed linked item appears in both Completed and Linked or promoted. An archived item appears in Archived and All captures. Related captures remain inspectable under the destination on Work. An inactive objective remains inactive until the person chooses to reactivate it.

## Promotion and safety

Promotion requires a chosen project, a reviewed title and a user-written outcome criterion. A person without a project can leave for the existing project creation flow. Opening or cancelling promotion creates nothing. Confirmation creates an objective with normal planning defaults and an unlocked draft criterion, then records the promotion in the same transaction. The prior selection remains unchanged, including an empty selection. **Focus objective** is a separate choice.

No capture action submits evidence, verifies work, earns Build Credits, changes an existing entitlement or spends in World. No background service, global shortcut, notifications, synchronization, recurring tasks or action queue are introduced.

See [ADR-0008](../decisions/ADR-0008-capture-and-promotion.md), the [command contract](../../contracts/README.md) and [verification notes](../implementation/STAGE_4_6A_VERIFICATION.md).
