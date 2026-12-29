# Stage 4.6B — Project Flow

## The Work view

Keep one current action, its stop condition and the objective's resumption note visible. Show a blocker or completion beside that action when relevant. **Project flow** opens the queue and references for the focused objective. Closing it returns to Work. A fresh objective can have a queue before it has a current action.

For example, someone preparing a diagram might be waiting for a measurement. They can block the current step with “Waiting for the frame width”, queue “Label the wiring” with “Every wire has a label” as the stopping point and make that step current. The measurement step retains its blocker. The objective and resumption note stay in place.

## Actions

| Control | Effect |
| --- | --- |
| Add step | Append a ready step with a description and a stop condition. |
| Edit step | Change the queued text and stop condition. Edit the current action in Work. |
| Move up / Move down | Change the order of queued steps for this objective only. Other steps keep their relative order. |
| Block / Edit blocker | Save a short explanation on the current action or a queued step. |
| Unblock / Reopen | Return a blocked or completed step to ready. |
| Mark done | Set the step to done and clear its blocker. Leave the saved action, focus, queue order and parent acceptance unchanged. |
| Make current | Review and confirm the switch. Exchange a ready step with the current action, retaining the displaced step's status. With no current action, close the gap instead. |

Step status changes only by explicit choice. Editing Work or saving a checkpoint updates the current action without rewriting previous checkpoint or opportunity snapshots. A done step remains available to reopen. No step changes the parent's allocation or issues Build Credits.

## References and recovery

**Add reference** saves a label and a location, link or source note as text. An explicit confirmation removes a reference. The app never follows the location, scans a file or uses it as proof. Portable records and recovery copies include these private notes.

The editor guards dirty drafts on cancellation. If a save fails, keep the draft available. Reload after a conflict and review the saved state. A replaced or changed target must be reviewed before starting a new edit. Drafts are in memory until saved.

Changes remain scoped to one active objective. There is no automatic scheduling, dependency graph, context export to another tool, routine tracking or new game behavior. See [ADR-0009](../decisions/ADR-0009-project-flow.md), the [command contract](../../contracts/README.md) and [verification report](../implementation/STAGE_4_6B_VERIFICATION.md).
