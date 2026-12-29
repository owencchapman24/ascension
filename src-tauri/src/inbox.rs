//! Capture owns no evidence, settlement or focus authority. Writes run inside
//! Repository::progress_change, including the durable replay check.
use crate::domain::*;
use crate::storage::{
    self,
    json::{self, changed, db, generation, insert, rows},
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct InboxState {
    pub captures: Vec<Capture>,
    pub commands: Vec<CaptureCommand>,
}

impl InboxState {
    pub fn normalize(&mut self) {
        self.captures.sort_by(|a, b| a.id.cmp(&b.id));
        self.commands.sort_by(|a, b| a.id.cmp(&b.id));
    }
    pub fn record_count(&self) -> usize {
        self.captures.len() + self.commands.len()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Capture {
    pub id: String,
    pub original_text: String,
    pub text: String,
    pub created_at: String,
    pub updated_at: String,
    pub revision: u32,
    pub completed: bool,
    pub archived: bool,
    #[serde(deserialize_with = "required_nullable")]
    pub linked_objective_id: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub promoted_objective_id: Option<String>,
    pub create_command_id: String,
    #[serde(deserialize_with = "required_nullable")]
    pub promotion_command_id: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct CaptureCommand {
    pub id: String,
    pub capture_id: String,
    pub expected_generation: String,
    pub input: CommittedInput,
    pub digest: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum CommittedInput {
    Create {
        text: String,
    },
    Promote {
        project_id: String,
        title: String,
        criterion: String,
        objective_id: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CreateCaptureInput {
    pub expected_generation: String,
    pub command_id: String,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PromoteCaptureInput {
    pub expected_generation: String,
    pub command_id: String,
    pub capture_id: String,
    pub project_id: String,
    pub title: String,
    pub criterion: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateCaptureInput {
    pub expected_generation: String,
    pub capture_id: String,
    pub change: CaptureChange,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum CaptureChange {
    Edit {
        text: String,
    },
    Complete {
        completed: bool,
    },
    Archive {
        archived: bool,
    },
    Link {
        #[serde(deserialize_with = "required_nullable")]
        objective_id: Option<String>,
    },
}

#[derive(Clone, Debug, Serialize)]
pub struct CaptureResult {
    pub workspace: Workspace,
    pub capture: Capture,
}

fn capture_text(value: &str) -> Result<(), CommandError> {
    text(value, 1000, "Capture")?;
    if value.contains(['\r', '\n', '\u{2028}', '\u{2029}']) {
        return Err(CommandError::invalid("Keep the capture on one line."));
    }
    Ok(())
}

pub(crate) fn read(c: &Connection) -> Result<InboxState, CommandError> {
    Ok(InboxState {
        captures: rows(c, "captures")?,
        commands: rows(c, "capture_commands")?,
    })
}

pub(crate) fn clear(c: &Connection) -> Result<(), CommandError> {
    db(c.execute_batch("DELETE FROM capture_commands; DELETE FROM captures;"))
}

pub(crate) fn restore(c: &Connection, state: &InboxState) -> Result<(), CommandError> {
    for row in &state.captures {
        insert(c, "captures", &row.id, row)?;
    }
    for command in &state.commands {
        insert(c, "capture_commands", &command.id, command)?;
    }
    Ok(())
}

fn lookup<T: DeserializeOwned>(
    c: &Connection,
    sql: &str,
    id: &str,
) -> Result<Option<T>, CommandError> {
    valid_id(id)?;
    db(c.query_row(sql, [id], |row| row.get::<_, String>(0))
        .optional())?
    .map(|payload| serde_json::from_str(&payload).map_err(|_| CommandError::storage()))
    .transpose()
}

fn get(c: &Connection, id: &str) -> Result<Capture, CommandError> {
    lookup(c, "SELECT payload FROM captures WHERE id=?1", id)?
        .ok_or_else(|| CommandError::invalid("The capture does not exist."))
}

impl CaptureCommand {
    // Detect damaged inputs after a destination edit. Validate the record
    // graph independently, since a portable checksum cannot prove authorship.
    fn checksum(&self) -> Result<String, CommandError> {
        let data = json::encode(&(
            &self.id,
            &self.capture_id,
            &self.expected_generation,
            &self.input,
        ))?;
        Ok(format!("{:x}", Sha256::digest(data.as_bytes())))
    }
    fn record(mut self, c: &Connection) -> Result<(), CommandError> {
        self.digest = self.checksum()?;
        insert(c, "capture_commands", &self.id, &self)
    }
}

// Check the original request before the live generation, even if the capture
// was later edited or restored. Return the current row with its stable ID.
fn replay(
    c: &Connection,
    command_id: &str,
    expected: &str,
    matches: impl FnOnce(&CaptureCommand) -> bool,
) -> Result<Option<Capture>, CommandError> {
    let receipt: Option<CaptureCommand> = lookup(
        c,
        "SELECT payload FROM capture_commands WHERE id=?1",
        command_id,
    )?;
    if let Some(receipt) = receipt {
        if receipt.expected_generation != expected || !matches(&receipt) {
            return Err(CommandError::new(
                "command_conflict",
                "This command was already used with different capture details.",
            ));
        }
        return get(c, &receipt.capture_id).map(Some);
    }
    generation(c, expected)?;
    Ok(None)
}

pub(crate) fn create(c: &Connection, i: CreateCaptureInput) -> Result<Capture, CommandError> {
    if let Some(saved) = replay(
        c,
        &i.command_id,
        &i.expected_generation,
        |cmd| matches!(&cmd.input, CommittedInput::Create { text } if text == &i.text),
    )? {
        return Ok(saved);
    }
    capture_text(&i.text)?;
    let timestamp = now();
    let row = Capture {
        id: new_id(),
        original_text: i.text.clone(),
        text: i.text.clone(),
        created_at: timestamp.clone(),
        updated_at: timestamp,
        revision: 1,
        completed: false,
        archived: false,
        linked_objective_id: None,
        promoted_objective_id: None,
        create_command_id: i.command_id.clone(),
        promotion_command_id: None,
    };
    insert(c, "captures", &row.id, &row)?;
    CaptureCommand {
        id: i.command_id,
        capture_id: row.id.clone(),
        expected_generation: i.expected_generation,
        input: CommittedInput::Create { text: i.text },
        digest: String::new(),
    }
    .record(c)?;
    changed(c)?;
    Ok(row)
}

fn save(c: &Connection, row: &mut Capture) -> Result<(), CommandError> {
    row.revision = next_revision(row.revision)?;
    row.updated_at = now();
    json::update(c, "captures", &row.id, row)
}

pub(crate) fn update(c: &Connection, i: UpdateCaptureInput) -> Result<Capture, CommandError> {
    generation(c, &i.expected_generation)?;
    let mut row = get(c, &i.capture_id)?;
    if row.archived && !matches!(&i.change, CaptureChange::Archive { .. }) {
        return Err(CommandError::invalid(
            "Restore this capture before changing it.",
        ));
    }
    let before = row.clone();
    match i.change {
        CaptureChange::Edit { text } => {
            capture_text(&text)?;
            row.text = text;
        }
        CaptureChange::Complete { completed } => row.completed = completed,
        CaptureChange::Archive { archived } => row.archived = archived,
        CaptureChange::Link { objective_id } => {
            if row.promoted_objective_id.is_some() {
                return Err(CommandError::invalid(
                    "A promoted capture keeps its original objective.",
                ));
            }
            if let Some(id) = &objective_id {
                valid_id(id)?;
                if !db(c.query_row(
                    "SELECT EXISTS(SELECT 1 FROM objectives WHERE id=?1)",
                    [id],
                    |r| r.get::<_, bool>(0),
                ))? {
                    return Err(CommandError::invalid("The objective does not exist."));
                }
            }
            row.linked_objective_id = objective_id;
        }
    }
    if row != before {
        save(c, &mut row)?;
        changed(c)?;
    }
    Ok(row)
}

pub(crate) fn promote(c: &Connection, i: PromoteCaptureInput) -> Result<Capture, CommandError> {
    if let Some(saved) = replay(c, &i.command_id, &i.expected_generation, |cmd| {
        cmd.capture_id == i.capture_id
            && matches!(
                &cmd.input,
                CommittedInput::Promote { project_id, title, criterion, .. }
                    if project_id == &i.project_id && title == &i.title && criterion == &i.criterion
            )
    })? {
        return Ok(saved);
    }
    let mut row = get(c, &i.capture_id)?;
    if row.archived
        || row.completed
        || row.linked_objective_id.is_some()
        || row.promoted_objective_id.is_some()
    {
        return Err(CommandError::invalid(
            "Only an open, unlinked inbox capture can become a new objective.",
        ));
    }
    let before = storage::read_workspace(c)?;
    let mut after = before.clone();
    let objective_id = crate::service::append_objective(
        &mut after,
        i.project_id.clone(),
        i.title.clone(),
        i.criterion.clone(),
    )?;
    after.generation = new_id();
    storage::apply_workspace_changes(c, &before, &after)?;
    row.promoted_objective_id = Some(objective_id.clone());
    row.promotion_command_id = Some(i.command_id.clone());
    save(c, &mut row)?;
    CaptureCommand {
        id: i.command_id,
        capture_id: i.capture_id,
        expected_generation: i.expected_generation,
        input: CommittedInput::Promote {
            project_id: i.project_id,
            title: i.title,
            criterion: i.criterion,
            objective_id,
        },
        digest: String::new(),
    }
    .record(c)?;
    Ok(row)
}

// Imports must prove a one-to-one match in both directions. A receipt alone
// cannot register a successful create or promotion. The source remains the
// authority for the original text and the permanent destination.
pub(crate) fn validate(state: &InboxState, records: &RecordSet) -> Result<(), CommandError> {
    if state.record_count() == 0 {
        return Ok(());
    }
    let invalid = || {
        CommandError::invalid("A capture, its destination or its command history is inconsistent.")
    };
    let mut commands: HashMap<_, _> = state.commands.iter().map(|cmd| (&cmd.id, cmd)).collect();
    let objectives: HashMap<_, _> = records.objectives.iter().map(|o| (&o.id, o)).collect();
    let local: HashSet<_> = records
        .progress
        .as_ref()
        .ok_or_else(invalid)?
        .parents
        .iter()
        .filter(|parent| parent.provenance == "local_created")
        .map(|parent| &parent.parent_id)
        .collect();
    let mut promotions = HashSet::new();
    for cmd in &state.commands {
        valid_id(&cmd.expected_generation)?;
        if cmd.digest != cmd.checksum()? {
            return Err(invalid());
        }
    }
    for row in &state.captures {
        validate_timestamp(&row.created_at)?;
        validate_timestamp(&row.updated_at)?;
        capture_text(&row.original_text)?;
        capture_text(&row.text)?;
        let create = commands
            .remove(&row.create_command_id)
            .ok_or_else(invalid)?;
        if create.capture_id != row.id
            || !matches!(&create.input, CommittedInput::Create { text } if text == &row.original_text)
        {
            return Err(invalid());
        }
        let minimum = 1
            + u32::from(row.original_text != row.text)
            + u32::from(row.completed)
            + u32::from(row.archived)
            + u32::from(row.linked_objective_id.is_some())
            + u32::from(row.promoted_objective_id.is_some());
        if row.revision < minimum
            || (row.revision == 1 && row.created_at != row.updated_at)
            || row
                .linked_objective_id
                .as_ref()
                .is_some_and(|id| !objectives.contains_key(id))
            || row.promotion_command_id.is_some() != row.promoted_objective_id.is_some()
        {
            return Err(invalid());
        }
        if let Some(id) = &row.promotion_command_id {
            let receipt = commands.remove(id).ok_or_else(invalid)?;
            let CommittedInput::Promote {
                objective_id,
                project_id,
                title,
                criterion,
            } = &receipt.input
            else {
                return Err(invalid());
            };
            let objective = objectives.get(objective_id).ok_or_else(invalid)?;
            text(title, 500, "Objective title")?;
            text(criterion, 2000, "Criterion")?;
            if row.linked_objective_id.is_some()
                || receipt.capture_id != row.id
                || row.promoted_objective_id.as_ref() != Some(objective_id)
                || !promotions.insert(objective_id)
                || !local.contains(objective_id)
                || &objective.project_id != project_id
                || (objective.revision == 1
                    && (&objective.title != title || &objective.criterion != criterion))
            {
                return Err(invalid());
            }
        }
    }
    if !commands.is_empty() {
        return Err(invalid());
    }
    Ok(())
}

#[cfg(test)]
mod tests;
