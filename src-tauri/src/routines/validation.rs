use super::*;
use std::collections::{HashMap, HashSet};

// Shared record validation checks global identity, revisions, and timestamps.
// This pass also checks imported snapshots, without consulting today's clock.
pub(crate) fn validate(state: &RoutineState) -> Result<(), CommandError> {
    let mut definitions = HashMap::new();
    for routine in &state.definitions {
        check_title(&routine.title)?;
        routine.schedule.validate()?;
        date(&routine.starts_on)?;
        definitions.insert(&routine.id, routine);
    }
    let mut keys = HashSet::new();
    let mut resolved = Vec::new();
    let mut weeks: HashMap<_, Vec<_>> = HashMap::new();
    for row in &state.occurrences {
        let Some(owner) = definitions.get(&row.routine_id) else {
            return Err(CommandError::invalid(
                "A routine entry has no matching routine.",
            ));
        };
        if !keys.insert((&row.routine_id, &row.period_start, row.slot)) {
            return Err(CommandError::invalid(
                "A routine slot appears more than once.",
            ));
        }
        check_title(&row.title)?;
        row.schedule.validate()?;
        if !row.schedule.same_kind(&owner.schedule) {
            return Err(CommandError::invalid("A routine changed schedule type."));
        }
        let period = date(&row.period_start)?;
        let recorded = date(&row.recorded_on)?;
        match &row.schedule {
            RoutineSchedule::Scheduled {
                weekdays,
                keep_open,
            } => {
                if row.slot != 1
                    || !weekdays.contains(&(period.weekday().number_from_monday() as u8))
                    || recorded < period
                    || (!keep_open && recorded != period)
                {
                    return Err(CommandError::invalid("Invalid scheduled routine entry."));
                }
                if row.status != OccurrenceStatus::Open {
                    resolved.push((&row.routine_id, period, recorded));
                }
            }
            RoutineSchedule::Weekly { target } => {
                if period != monday(recorded)
                    || !(1..=*target).contains(&row.slot)
                    || row.status == OccurrenceStatus::Skipped
                {
                    return Err(CommandError::invalid("Invalid weekly routine entry."));
                }
                weeks
                    .entry((&row.routine_id, period))
                    .or_default()
                    .push(row);
            }
        }
    }
    // At most one resolved scheduled occurrence can cover any given day.
    resolved.sort_unstable();
    if resolved
        .windows(2)
        .any(|pair| pair[0].0 == pair[1].0 && pair[0].2 >= pair[1].1)
    {
        return Err(CommandError::invalid("Scheduled routine entries overlap."));
    }
    for entries in weeks.values_mut() {
        entries.sort_unstable_by_key(|r| r.slot);
        for (index, entry) in entries.iter().enumerate() {
            // Only completed slots count toward "Undo last". An undone
            // slot can keep an older date until it is reported again.
            let out_of_order = index > 0
                && entry.status == OccurrenceStatus::Done
                && (entries[index - 1].status != OccurrenceStatus::Done
                    || entries[index - 1].recorded_on > entry.recorded_on);
            if usize::from(entry.slot) != index + 1
                || entry.schedule != entries[0].schedule
                || out_of_order
            {
                return Err(CommandError::invalid(
                    "Weekly slots must share one target and be completed in order.",
                ));
            }
        }
    }
    Ok(())
}
