use super::RoutineState;
use crate::domain::CommandError;
use crate::storage::json::{db, insert, rows, update};
use rusqlite::Connection;
use serde::Serialize;
use std::collections::HashMap;

pub(crate) fn read(c: &Connection) -> Result<RoutineState, CommandError> {
    Ok(RoutineState {
        definitions: rows(c, "routine_definitions")?,
        occurrences: rows(c, "routine_occurrences")?,
    })
}

pub(crate) fn clear(c: &Connection) -> Result<(), CommandError> {
    db(c.execute_batch("DELETE FROM routine_occurrences; DELETE FROM routine_definitions;"))
}

pub(crate) fn restore(c: &Connection, state: &RoutineState) -> Result<(), CommandError> {
    sync(c, &RoutineState::default(), state)
}

pub(crate) fn sync(
    c: &Connection,
    before: &RoutineState,
    after: &RoutineState,
) -> Result<(), CommandError> {
    sync_rows(
        c,
        "routine_definitions",
        &before.definitions,
        &after.definitions,
        |row| &row.id,
    )?;
    sync_rows(
        c,
        "routine_occurrences",
        &before.occurrences,
        &after.occurrences,
        |row| &row.id,
    )
}

// Only a confirmed replacement may discard saved routines or history.
fn sync_rows<T: Eq + Serialize>(
    c: &Connection,
    table: &'static str,
    before: &[T],
    after: &[T],
    id: fn(&T) -> &str,
) -> Result<(), CommandError> {
    let mut previous: HashMap<_, _> = before.iter().map(|row| (id(row), row)).collect();
    for row in after {
        match previous.remove(id(row)) {
            Some(old) if old == row => {}
            Some(_) => update(c, table, id(row), row)?,
            None => insert(c, table, id(row), row)?,
        }
    }
    if !previous.is_empty() {
        return Err(CommandError::invalid(
            "Routine edits cannot remove saved records.",
        ));
    }
    Ok(())
}
