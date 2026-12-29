# Stage 4.7 — Routines and Weekly Targets

A routine answers “What do I repeat?” A weekly target answers “How many times this week?” Both work offline without setting up a project, accepting a criterion or starting a study.

## From Work

Choose **Routines → Add routine** and enter a name. The default schedule includes every day. Choose the pattern before saving. A saved routine keeps its pattern so its history always has the same meaning. The name, weekdays, carry preference or weekly target can be edited later.

| Pattern | Example | What you see |
| --- | --- | --- |
| Scheduled days | Check seedlings on Tuesday and Friday | On a selected day, choose **Mark done** or **Skip**. **Reopen** allows a correction that day. Unrecorded days pass quietly. |
| Scheduled days with **Keep one unfinished item open** | Review a supply order on Tuesdays and Fridays | If Tuesday passes, the Tuesday item stays visible. Resolving it on Friday covers the interval through Friday. The next one appears on Tuesday. |
| Weekly target | Sketch three times this week | **Log one** adds one activity. Multiple entries on the same day are fine. **Undo last** reverses the most recent counted activity. At the target, logging stops until an undo or a new week. |

A week runs Monday through Sunday in the device's local calendar. A new routine is available from the day it is created. Weekly targets range from 1 to 21 and are never prorated. The first activity fixes that week's target, even if undone. Editing a target before any activity takes effect immediately. Editing it after an activity changes the following week. A new week starts at zero without carrying a deficit.

## Pausing, editing and history

**Pause** stops new entries. **Resume** starts scheduling from today. A pause never erases an entry or resets this week's count. Changing weekdays or the carry preference also starts scheduling from today and replaces any unrecorded item. A title edit alone leaves the schedule in place.

**History** lists recorded entries across routines, including paused ones, with each entry's saved name, period, date and latest status. Reopening or undoing updates the same entry. Logging that item again reuses its identity. This is a record of the latest correction to each occurrence. There is no separate event for each click. Reading a routine, leaving the app closed, or missing a day creates no record. Older periods remain visible and read-only.

Closing a changed editor requires a discard decision. Failed writes keep the editor draft available in memory. Review saved data after a conflict or an uncertain response. If the device date moves behind an existing entry, that routine blocks further logging until the date catches up. Dates already recorded stay fixed.

## Boundaries

The app opens on Work and preserves the selected objective, current action, queue, notes, Inbox and checkpoints. Routine history is private and included in complete exports and recovery copies. It stays out of **Copy project context**. Routine entries are self-reports. They cannot register evidence, change an objective or an opportunity, issue Build Credits, or affect the Commonwealth. There is no recurring reward, daily streak, reminder service, automatic scheduling of project work or external calendar connection.

See [ADR-0011](../decisions/ADR-0011-routine-periods.md), [the storage and command contract](../../contracts/README.md) and [verification](../implementation/STAGE_4_7_VERIFICATION.md).
