use super::{FlowState, FlowStep};
use crate::domain::CommandError;
use crate::storage::json::{db, insert, rows, update};
use rusqlite::Connection;
use std::collections::HashMap;

pub(crate) fn read(c: &Connection) -> Result<FlowState, CommandError> {
    Ok(FlowState {
        steps: rows(c, "flow_steps")?,
        references: rows(c, "flow_references")?,
    })
}

pub(crate) fn clear(c: &Connection) -> Result<(), CommandError> {
    db(c.execute_batch("DELETE FROM flow_steps; DELETE FROM flow_references;"))
}

pub(crate) fn restore(c: &Connection, flow: &FlowState) -> Result<(), CommandError> {
    for step in &flow.steps {
        insert(c, "flow_steps", &step.id, step)?;
    }
    for link in &flow.references {
        insert(c, "flow_references", &link.id, link)?;
    }
    Ok(())
}

pub(crate) fn sync(
    c: &Connection,
    before: &FlowState,
    after: &FlowState,
) -> Result<(), CommandError> {
    let mut steps: HashMap<_, _> = before.steps.iter().map(|s| (&s.id, s)).collect();
    // Release the previous current-action pointer before claiming it, regardless
    // of how the two IDs sort. The unique FK is enforced on every statement.
    let mut selected: Option<&FlowStep> = None;
    for step in &after.steps {
        match steps.remove(&step.id) {
            Some(old) if old == step => {}
            Some(old) if old.current_action_id.is_none() && step.current_action_id.is_some() => {
                if selected.replace(step).is_some() {
                    return Err(CommandError::storage());
                }
            }
            Some(_) => update(c, "flow_steps", &step.id, step)?,
            None => insert(c, "flow_steps", &step.id, step)?,
        }
    }
    if !steps.is_empty() {
        return Err(CommandError::invalid(
            "A queue change cannot remove a step.",
        ));
    }
    if let Some(step) = selected {
        update(c, "flow_steps", &step.id, step)?;
    }

    let mut links: HashMap<_, _> = before.references.iter().map(|r| (&r.id, r)).collect();
    for link in &after.references {
        match links.remove(&link.id) {
            Some(old) if old == link => {}
            Some(_) => update(c, "flow_references", &link.id, link)?,
            None => insert(c, "flow_references", &link.id, link)?,
        }
    }
    for id in links.keys() {
        if db(c.execute("DELETE FROM flow_references WHERE id=?1", [id]))? != 1 {
            return Err(CommandError::storage());
        }
    }
    Ok(())
}
