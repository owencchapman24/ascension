//! Local calendar routines. Only explicit reports occupy a slot. Reading
//! the calendar cannot accrue debt, change focus or create a reward.
use crate::domain::{CommandError, new_id, next_revision, text};
use chrono::{Datelike, Days, NaiveDate};
use serde::{Deserialize, Serialize};

mod persistence;
pub(crate) use persistence::{clear, read, restore, sync};
mod validation;
pub(crate) use validation::validate;
#[cfg(test)]
mod tests;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RoutineState {
    pub definitions: Vec<Routine>,
    pub occurrences: Vec<RoutineOccurrence>,
}

impl RoutineState {
    pub fn normalize(&mut self) {
        self.definitions.sort_by(|a, b| a.id.cmp(&b.id));
        self.occurrences.sort_by(|a, b| a.id.cmp(&b.id));
    }

    pub fn record_count(&self) -> usize {
        self.definitions.len() + self.occurrences.len()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Routine {
    pub id: String,
    pub revision: u32,
    pub created_at: String,
    pub updated_at: String,
    pub title: String,
    pub schedule: RoutineSchedule,
    pub paused: bool,
    // Earliest eligible local date after creation, a schedule change or resume.
    pub starts_on: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum RoutineSchedule {
    Scheduled { weekdays: Vec<u8>, keep_open: bool },
    Weekly { target: u8 },
}

impl RoutineSchedule {
    fn validate(&self) -> Result<(), CommandError> {
        match self {
            Self::Scheduled { weekdays, .. } => {
                if weekdays.is_empty()
                    || weekdays.iter().any(|day| !(1..=7).contains(day))
                    || weekdays.windows(2).any(|pair| pair[0] >= pair[1])
                {
                    return Err(CommandError::invalid(
                        "Choose at least one weekday, in order from Monday to Sunday without duplicates.",
                    ));
                }
            }
            Self::Weekly { target } if !(1..=21).contains(target) => {
                return Err(CommandError::invalid(
                    "Choose a weekly target from 1 to 21.",
                ));
            }
            _ => {}
        }
        Ok(())
    }

    fn same_kind(&self, other: &Self) -> bool {
        std::mem::discriminant(self) == std::mem::discriminant(other)
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OccurrenceStatus {
    Done,
    Skipped,
    Open,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RoutineOccurrence {
    pub id: String,
    pub revision: u32,
    pub created_at: String,
    pub updated_at: String,
    pub routine_id: String,
    pub period_start: String,
    pub slot: u8,
    pub recorded_on: String,
    pub status: OccurrenceStatus,
    pub title: String,
    pub schedule: RoutineSchedule,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChangeRoutineInput {
    pub expected_generation: String,
    pub expected_date: String,
    pub change: RoutineChange,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum RoutineChange {
    Create {
        title: String,
        schedule: RoutineSchedule,
    },
    Edit {
        routine_id: String,
        title: String,
        schedule: RoutineSchedule,
    },
    SetPaused {
        routine_id: String,
        paused: bool,
    },
    Record {
        routine_id: String,
        period_start: String,
        slot: u8,
        status: OccurrenceStatus,
    },
}

fn check_title(title: &str) -> Result<(), CommandError> {
    text(title, 120, "Routine title")?;
    if title.contains(['\r', '\n']) {
        return Err(CommandError::invalid("Keep the routine title on one line."));
    }
    Ok(())
}

fn date(value: &str) -> Result<NaiveDate, CommandError> {
    value
        .parse::<NaiveDate>()
        .ok()
        .filter(|d| (1..=9999).contains(&d.year()) && d.to_string() == value)
        .ok_or_else(|| CommandError::invalid("Use a valid local date in YYYY-MM-DD format."))
}

fn monday(day: NaiveDate) -> NaiveDate {
    day - Days::new(day.weekday().num_days_from_monday().into())
}

fn unavailable() -> CommandError {
    CommandError::invalid(
        "This occurrence is unavailable. Review the routine and the current date.",
    )
}

// The last resolved date ends the entire outstanding interval. Find the
// next eligible day in at most seven probes, even after years offline.
fn scheduled_date(
    rows: &[&RoutineOccurrence],
    routine: &Routine,
    weekdays: &[u8],
    keep_open: bool,
    today: NaiveDate,
) -> Result<NaiveDate, CommandError> {
    let last = rows
        .iter()
        .filter(|r| r.status != OccurrenceStatus::Open)
        .max_by_key(|r| &r.recorded_on);
    let mut first = if keep_open {
        date(&routine.starts_on)?
    } else {
        today
    };
    if let Some(row) = last {
        let resolved = date(&row.recorded_on)?;
        if resolved == today {
            return date(&row.period_start);
        }
        first = first.max(resolved + Days::new(1));
    }
    (0..7)
        .map(|n| first + Days::new(n))
        .take_while(|day| *day <= today)
        .find(|day| weekdays.contains(&(day.weekday().number_from_monday() as u8)))
        .ok_or_else(unavailable)
}

fn check_slot<'a>(
    routine: &'a Routine,
    rows: &[&'a RoutineOccurrence],
    today: NaiveDate,
    period: NaiveDate,
    slot: u8,
    status: OccurrenceStatus,
) -> Result<&'a RoutineSchedule, CommandError> {
    let day = today.to_string();
    if routine.paused || routine.starts_on > day || rows.iter().any(|r| r.recorded_on > day) {
        return Err(unavailable());
    }
    match &routine.schedule {
        RoutineSchedule::Scheduled {
            weekdays,
            keep_open,
        } => {
            if slot != 1 || scheduled_date(rows, routine, weekdays, *keep_open, today)? != period {
                return Err(unavailable());
            }
            Ok(&routine.schedule)
        }
        RoutineSchedule::Weekly { .. } => {
            if period != monday(today) || status == OccurrenceStatus::Skipped {
                return Err(unavailable());
            }
            // The first entry fixes this week's target, even after undo. A
            // changed target applies to the next untouched week.
            let start = period.to_string();
            let week = rows.iter().filter(|r| r.period_start == start);
            let schedule = week
                .clone()
                .next()
                .map_or(&routine.schedule, |r| &r.schedule);
            let RoutineSchedule::Weekly { target } = schedule else {
                return Err(unavailable());
            };
            let done = week.filter(|r| r.status == OccurrenceStatus::Done).count();
            let expected = done + usize::from(status == OccurrenceStatus::Done);
            if slot == 0 || slot > *target || usize::from(slot) != expected {
                return Err(unavailable());
            }
            Ok(schedule)
        }
    }
}

pub(crate) fn change(
    state: &mut RoutineState,
    change: RoutineChange,
    today: NaiveDate,
    time: &str,
) -> Result<bool, CommandError> {
    let find = |id: &str| {
        state
            .definitions
            .iter()
            .position(|r| r.id == id)
            .ok_or_else(|| CommandError::invalid("Choose an existing routine."))
    };
    match change {
        RoutineChange::Create { title, schedule } => {
            check_title(&title)?;
            schedule.validate()?;
            state.definitions.push(Routine {
                id: new_id(),
                revision: 1,
                created_at: time.into(),
                updated_at: time.into(),
                title,
                schedule,
                starts_on: today.to_string(),
                paused: false,
            });
        }
        RoutineChange::Edit {
            routine_id,
            title,
            schedule,
        } => {
            check_title(&title)?;
            schedule.validate()?;
            let index = find(&routine_id)?;
            let routine = &mut state.definitions[index];
            if !routine.schedule.same_kind(&schedule) {
                return Err(CommandError::invalid(
                    "Create a separate routine for a different schedule type.",
                ));
            }
            if routine.schedule == schedule && routine.title == title {
                return Ok(false);
            }
            routine.revision = next_revision(routine.revision)?;
            if routine.schedule != schedule {
                routine.starts_on = today.to_string();
                routine.schedule = schedule;
            }
            routine.title = title;
            routine.updated_at = time.into();
        }
        RoutineChange::SetPaused { routine_id, paused } => {
            let index = find(&routine_id)?;
            let routine = &mut state.definitions[index];
            if routine.paused == paused {
                return Ok(false);
            }
            routine.revision = next_revision(routine.revision)?;
            routine.paused = paused;
            if !paused {
                routine.starts_on = today.to_string();
            }
            routine.updated_at = time.into();
        }
        RoutineChange::Record {
            routine_id,
            period_start,
            slot,
            status,
        } => {
            let routine = &state.definitions[find(&routine_id)?];
            let rows: Vec<_> = state
                .occurrences
                .iter()
                .filter(|r| r.routine_id == routine_id)
                .collect();
            let schedule =
                check_slot(routine, &rows, today, date(&period_start)?, slot, status)?.clone();
            let previous = state.occurrences.iter_mut().find(|r| {
                r.routine_id == routine_id && r.period_start == period_start && r.slot == slot
            });
            let open = previous
                .as_ref()
                .is_none_or(|r| r.status == OccurrenceStatus::Open);
            if open == (status == OccurrenceStatus::Open) {
                return Err(unavailable());
            }
            if let Some(row) = previous {
                row.revision = next_revision(row.revision)?;
                row.status = status;
                row.updated_at = time.into();
                // Undo keeps the original snapshot. Re-reporting uses the
                // same identity and records the newly confirmed local day.
                if status != OccurrenceStatus::Open {
                    row.title.clone_from(&routine.title);
                    row.schedule = schedule;
                    row.recorded_on = today.to_string();
                }
            } else {
                state.occurrences.push(RoutineOccurrence {
                    id: new_id(),
                    revision: 1,
                    created_at: time.into(),
                    updated_at: time.into(),
                    routine_id,
                    period_start,
                    slot,
                    recorded_on: today.to_string(),
                    status,
                    title: routine.title.clone(),
                    schedule,
                });
            }
        }
    }
    Ok(true)
}
