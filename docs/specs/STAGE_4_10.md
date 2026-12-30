# Stage 4.10 — Weekly Review

Start from the Stage 4.9 merge at `1568574`. Give someone returning to Work a way to read the week’s saved accounts, check routine targets and see what they currently plan to do next. Keep the review optional. Work opens on the saved action as before.

## From Work

Choose **Weekly review**. The dialog opens on the current local week with **Checkpoints** selected. It also works in an empty workspace. Finish or discard a Work editor before opening the review. An existing River Reach draft can stay open in the background.

- Use **Previous week** and **Next week** to move one calendar week. Allow at least the preceding week and stop at the current week. Offer the current week, the preceding week and older weeks with records in the date list. Keep an empty week selected when stepping through a gap.
- **This week** follows the current week across a Monday rollover. Keep an earlier week selected across midnight and on returning to the window.
- Show seven days from Monday through Sunday, daily counts for saved checkpoints and recorded routine completions, and their totals. A dash marks a future date. A zero means there are no matching records. Neither is an assessment of the person’s work.
- Use keyboard-accessible buttons to switch sections. Show ten rows at a time. **Show 10 more** focuses the first newly visible row. Escape and **Close review** return to the launcher.

## Reading the sections

| Section | Contents | Timing |
| --- | --- | --- |
| Checkpoints | Objective, project and the latest saved checkpoint note. Show a correction date when applicable. | Count each original checkpoint once on its local date, including for objectives that have since been paused or archived. |
| Routine activity | Completed entries, targets, skips, reopened entries and undos. Expand a routine for individual dates and saved names. | Use the recorded local day. A late report retains its earlier scheduled date in the details. Use the target stored for that week. |
| Current priorities | Active objectives in saved priority order, the current focus marker and the saved action if present. Distinguish blocked and done actions. | Always show the current plan. Selecting an earlier week does not reconstruct an earlier plan. |

Corrections remain available in Work history. A weekly target of three with two done and one undone shows two of three. Both completed entries can fall on one day. A current weekly routine can show zero before the first entry. Past weeks include recorded occurrences only. Missing days create no records, reminders, penalties or streaks.

## Limits and verification

Use the already loaded workspace and update the review when Work receives new saved records. Do not read drafts, reference locations, private resumption notes, opportunity observations, evidence or fictional rewards into the review. Do not write a review record, trigger a refresh command on open, change the selected objective, award credit or enroll anyone in a study.

Verify local week boundaries, corrections, frozen targets, same-day counts, keyboard behavior, narrow windows, offline use and exact recovery with isolated synthetic records. Preserve database v10, complete export v9, previous recovery points and all existing authority rules. See [ADR-0014](../decisions/ADR-0014-weekly-review.md) and the [verification report](../implementation/STAGE_4_10_VERIFICATION.md).
