# ADR-0014 — Weeks, corrections and current priorities

**Status** Accepted for [Stage 4.10](../specs/STAGE_4_10.md)

## Context

Work stores timestamped checkpoints, including append-only corrections. Routines store calendar dates and the latest status of each occurrence. Objective priority, focus and action text describe the current plan. Summarizing these records as though they all described the same point in time would misstate past activity.

## Decision

Derive the review in memory from the workspace Work already has. Reuse the local calendar helpers and midnight, focus and visibility handling from Routines. Moving the date selector or opening a row changes display state only.

- **Checkpoints.** Group by the local date of the original timestamp. Follow corrections to the latest applicable account up to today. Use the original day for the count and show the date of the latest correction. For example, correcting a Sunday note on Tuesday updates the earlier week. Both records stay in Work history.
- **Routines.** Use each occurrence’s stored reporting date, even if the device later changes time zone. Keep the frozen target of a recorded week, including after undo. Count only entries whose latest state is done. Show active weekly targets with no reports only for the current week. Previous unreported schedules cannot be recovered reliably from the current definition.
- **Priorities.** Use Work’s active objective order, selected objective ID and current action. The current Project Flow status may qualify that action. Never infer historical focus, completion or the next action from a checkpoint, routine count or queued step.

## Consequences

There is no second copy to synchronize and no migration, recovery format change or new command. An import or restore that changes the saved workspace also changes the next review. The review uses the current device time zone for timestamped checkpoints, so travel can shift a checkpoint across a date boundary. Project and objective titles follow the current records. The review cannot reproduce an immutable historical report.

Recorded counts have no evidence or reward authority. The existing study reflection remains separate. See [ADR-0007](ADR-0007-daily-work-and-recovery.md) and [ADR-0011](ADR-0011-routine-periods.md).
