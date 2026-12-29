# ADR-0009 — One current action and an ordered queue

**Status** Accepted for Stage 4.6B

## Decision

Keep the existing saved action as the single source of current wording and stop condition. Checkpoints and planned opportunities already refer to this action by identity and revision. The objective owns its resumption note. A queued step has its own identity, wording, stopping point and position. A current step points to the saved action and holds only its status and identity. It has no queue position or second copy of the text.

Database migration 008 adds empty step and reference tables without rewriting actions, notes or history. A saved action with no step row is implicitly ready. This avoids adding a record for each objective during upgrade. The first explicit status change or switch creates any required metadata. Ordinary action edits and checkpoints change the authoritative wording and leave explicit status alone.

**Make current** is the only queue operation that changes the saved action. The chosen step must be ready. When there is an existing action, move its wording, stopping point and status into the exact queue position vacated by the chosen step. Preserve the outgoing step's identity if one exists. Keep the saved action's ID and increment its revision even if both texts match. When no action exists, create one and close the queue gap. Keep the chosen step ID and point it to the action. All writes share one immediate SQLite transaction and generation check. Failing any write, capacity check or validation rolls back the entire switch.

## Consequences

Reordering applies only to the complete list of queued IDs for one active objective. Marking a step done, recording a blocker or reopening a step never changes order, focus, history, evidence or Build Credits. Text references belong to the objective and have no file, network or verification capability. No process chooses or advances work.

Every mutation names the generation it was based on. A committed change advances it. Repeating an old request after a lost response cannot apply the same change twice against that generation. Reload saved data to resolve uncertainty. This differs from the Inbox's durable command receipts, which can return the prior result.

Complete export v7 carries the two new collections. Exports through v6 can restore only where no Project Flow records would be lost. Earlier daily snapshots keep their original export version. Existing caps apply to new records as well as older ones.
