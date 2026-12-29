//! Objective-scoped planning. The saved Work action is the only source of
//! current wording. Queue changes have no evidence or settlement authority.
use crate::daily::ObjectiveStatus;
use crate::domain::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

mod persistence;
pub(crate) use persistence::{clear, read, restore, sync};

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct FlowState {
    pub steps: Vec<FlowStep>,
    pub references: Vec<FlowReference>,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StepStatus {
    Ready,
    Blocked,
    Done,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct FlowStep {
    pub id: String,
    pub objective_id: String,
    pub revision: u32,
    pub created_at: String,
    pub updated_at: String,
    #[serde(deserialize_with = "required_nullable")]
    pub current_action_id: Option<String>,
    #[serde(deserialize_with = "required_position")]
    pub position: Option<u32>,
    #[serde(deserialize_with = "required_nullable")]
    pub description: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub stop_condition: Option<String>,
    pub status: StepStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub blocked_reason: Option<String>,
}

fn required_position<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u32>, D::Error> {
    Option::<u32>::deserialize(d)
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct FlowReference {
    pub id: String,
    pub objective_id: String,
    pub revision: u32,
    pub created_at: String,
    pub updated_at: String,
    pub label: String,
    pub location: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChangeFlowInput {
    pub expected_generation: String,
    pub objective_id: String,
    pub change: FlowChange,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum FlowChange {
    AddStep {
        description: String,
        stop_condition: String,
    },
    EditStep {
        step_id: String,
        description: String,
        stop_condition: String,
    },
    SetStatus {
        #[serde(deserialize_with = "required_nullable")]
        step_id: Option<String>,
        status: StepStatus,
        #[serde(deserialize_with = "required_nullable")]
        blocked_reason: Option<String>,
    },
    Reorder {
        step_ids: Vec<String>,
    },
    MakeCurrent {
        step_id: String,
    },
    AddReference {
        label: String,
        location: String,
    },
    EditReference {
        reference_id: String,
        label: String,
        location: String,
    },
    RemoveReference {
        reference_id: String,
    },
}

fn check_status(status: StepStatus, reason: Option<&str>) -> Result<(), CommandError> {
    match (status, reason) {
        (StepStatus::Blocked, Some(reason)) => text(reason, 500, "Blocked reason"),
        (StepStatus::Blocked, None) => Err(CommandError::invalid(
            "Describe what is blocking this step.",
        )),
        (_, None) => Ok(()),
        (_, Some(_)) => Err(CommandError::invalid(
            "Only blocked steps can have a blocked reason.",
        )),
    }
}

fn check_step(description: &str, stop: &str) -> Result<(), CommandError> {
    text(description, 2_000, "Action")?;
    text(stop, 2_000, "Stop condition")
}
fn check_reference(label: &str, location: &str) -> Result<(), CommandError> {
    text(label, 120, "Reference label")?;
    text(location, 2_000, "Reference location")
}

// The common record validator checks ID uniqueness, revisions and timestamps.
// Check ownership, the exclusive source of text, and the full queue here.
pub(crate) fn validate(flow: &FlowState, records: &RecordSet) -> Result<(), CommandError> {
    if flow.record_count() == 0 {
        return Ok(());
    }
    let objectives: HashSet<_> = records.objectives.iter().map(|row| &row.id).collect();
    let actions: HashMap<_, _> = records
        .actions
        .iter()
        .map(|a| (&a.objective_id, &a.id))
        .collect();
    let mut current = HashSet::new();
    let mut positions: HashMap<_, HashSet<u32>> = HashMap::new();
    for step in &flow.steps {
        if !objectives.contains(&step.objective_id) {
            return Err(CommandError::invalid(
                "A step belongs to a missing objective.",
            ));
        }
        check_status(step.status, step.blocked_reason.as_deref())?;
        match (
            &step.current_action_id,
            step.position,
            &step.description,
            &step.stop_condition,
        ) {
            (Some(id), None, None, None)
                if actions.get(&step.objective_id) == Some(&id)
                    && current.insert(&step.objective_id) => {}
            (None, Some(position), Some(description), Some(stop)) => {
                check_step(description, stop)?;
                if !positions
                    .entry(&step.objective_id)
                    .or_default()
                    .insert(position)
                {
                    return Err(CommandError::invalid(
                        "Two steps have the same queue position.",
                    ));
                }
            }
            _ => {
                return Err(CommandError::invalid(
                    "A step has an invalid queue entry or current action.",
                ));
            }
        }
    }
    if positions
        .values()
        .any(|set| set.iter().any(|&p| p as usize >= set.len()))
    {
        return Err(CommandError::invalid(
            "Queue positions must start at zero and have no gaps.",
        ));
    }
    for link in &flow.references {
        if !objectives.contains(&link.objective_id) {
            return Err(CommandError::invalid(
                "A reference belongs to a missing objective.",
            ));
        }
        check_reference(&link.label, &link.location)?;
    }
    Ok(())
}

impl FlowStep {
    fn new(objective_id: &str, time: &str) -> Self {
        Self {
            id: new_id(),
            objective_id: objective_id.into(),
            revision: 1,
            created_at: time.into(),
            updated_at: time.into(),
            current_action_id: None,
            position: None,
            description: None,
            stop_condition: None,
            status: StepStatus::Ready,
            blocked_reason: None,
        }
    }

    fn revise(&mut self, time: &str) -> Result<(), CommandError> {
        self.revision = next_revision(self.revision)?;
        self.updated_at = time.into();
        Ok(())
    }
}

impl FlowState {
    pub fn normalize(&mut self) {
        self.steps.sort_by(|a, b| a.id.cmp(&b.id));
        self.references.sort_by(|a, b| a.id.cmp(&b.id));
    }

    pub fn record_count(&self) -> usize {
        self.steps.len() + self.references.len()
    }

    fn queued_mut(&mut self, owner: &str, id: &str) -> Result<&mut FlowStep, CommandError> {
        self.steps
            .iter_mut()
            .find(|s| s.objective_id == owner && s.id == id && s.position.is_some())
            .ok_or_else(|| CommandError::invalid("Choose a queued step from this objective."))
    }

    fn reorder(
        &mut self,
        owner: &str,
        step_ids: &[String],
        time: &str,
    ) -> Result<bool, CommandError> {
        let mut order: HashMap<&str, u32> = step_ids
            .iter()
            .enumerate()
            .map(|(i, id)| (id.as_str(), i as u32))
            .collect();
        let invalid =
            || CommandError::invalid("Supply each queued step from this objective exactly once.");
        if order.len() != step_ids.len() {
            return Err(invalid());
        }
        let mut changed = false;
        for row in self
            .steps
            .iter_mut()
            .filter(|s| s.objective_id == owner && s.position.is_some())
        {
            let position = order.remove(row.id.as_str()).ok_or_else(invalid)?;
            if row.position != Some(position) {
                row.position = Some(position);
                row.revise(time)?;
                changed = true;
            }
        }
        if !order.is_empty() {
            return Err(invalid());
        }
        Ok(changed)
    }
}

fn set_status(
    workspace: &mut Workspace,
    owner: &str,
    id: Option<&str>,
    status: StepStatus,
    reason: Option<String>,
    time: &str,
) -> Result<bool, CommandError> {
    check_status(status, reason.as_deref())?;
    let flow = &mut workspace.flow;
    let row = if let Some(id) = id {
        flow.queued_mut(owner, id)?
    } else {
        let action = workspace
            .actions
            .iter()
            .find(|a| a.objective_id == owner)
            .ok_or_else(|| CommandError::invalid("Save a current action first."))?;
        let Some(row) = flow
            .steps
            .iter_mut()
            .find(|s| s.current_action_id.as_ref() == Some(&action.id))
        else {
            if status == StepStatus::Ready {
                return Ok(false);
            }
            flow.steps.push(FlowStep {
                current_action_id: Some(action.id.clone()),
                status,
                blocked_reason: reason,
                ..FlowStep::new(owner, time)
            });
            return Ok(true);
        };
        row
    };
    if row.status == status && row.blocked_reason == reason {
        return Ok(false);
    }
    row.status = status;
    row.blocked_reason = reason;
    row.revise(time)?;
    Ok(true)
}

// Move wording instead of copying it into a second editable source. A switch
// always advances the action revision, even between identically worded steps.
fn make_current(
    workspace: &mut Workspace,
    owner: &str,
    id: &str,
    time: &str,
) -> Result<(), CommandError> {
    let flow = &mut workspace.flow;
    let chosen = flow.queued_mut(owner, id)?;
    if chosen.status != StepStatus::Ready {
        return Err(CommandError::invalid(
            "Unblock or reopen this step before making it current.",
        ));
    }
    let position = chosen.position.take().ok_or_else(CommandError::storage)?;
    let description = chosen
        .description
        .take()
        .ok_or_else(CommandError::storage)?;
    let stop_condition = chosen
        .stop_condition
        .take()
        .ok_or_else(CommandError::storage)?;
    chosen.revise(time)?;

    if let Some(action) = workspace
        .actions
        .iter_mut()
        .find(|a| a.objective_id == owner)
    {
        let previous = if let Some(step) = flow
            .steps
            .iter_mut()
            .find(|s| s.current_action_id.as_ref() == Some(&action.id))
        {
            step.revise(time)?;
            step
        } else {
            flow.steps.push(FlowStep::new(owner, time));
            flow.steps.last_mut().ok_or_else(CommandError::storage)?
        };
        previous.current_action_id = None;
        previous.position = Some(position);
        previous.description = Some(std::mem::replace(&mut action.description, description));
        previous.stop_condition = Some(std::mem::replace(
            &mut action.stop_condition,
            stop_condition,
        ));
        action.revision = next_revision(action.revision)?;
        action.updated_at = time.into();
        flow.steps
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or_else(CommandError::storage)?
            .current_action_id = Some(action.id.clone());
    } else {
        let action = NextAction {
            id: new_id(),
            objective_id: owner.into(),
            description,
            stop_condition,
            revision: 1,
            created_at: time.into(),
            updated_at: time.into(),
        };
        chosen.current_action_id = Some(action.id.clone());
        workspace.actions.push(action);
        for row in flow.steps.iter_mut().filter(|s| s.objective_id == owner) {
            if let Some(p) = row.position
                && p > position
            {
                row.position = Some(p - 1);
                row.revise(time)?;
            }
        }
    }
    Ok(())
}

pub(crate) fn change(
    workspace: &mut Workspace,
    input: ChangeFlowInput,
) -> Result<bool, CommandError> {
    let owner = input.objective_id;
    if !workspace
        .daily
        .objectives
        .iter()
        .any(|o| o.objective_id == owner && o.status == ObjectiveStatus::Active)
    {
        return Err(CommandError::invalid(
            "Choose an active objective before changing its project flow.",
        ));
    }
    let time = now();
    let flow = &mut workspace.flow;
    match input.change {
        FlowChange::AddStep {
            description,
            stop_condition,
        } => {
            check_step(&description, &stop_condition)?;
            let position = flow
                .steps
                .iter()
                .filter(|s| s.objective_id == owner && s.position.is_some())
                .count() as u32;
            flow.steps.push(FlowStep {
                description: Some(description),
                stop_condition: Some(stop_condition),
                position: Some(position),
                ..FlowStep::new(&owner, &time)
            });
        }
        FlowChange::EditStep {
            step_id,
            description,
            stop_condition,
        } => {
            let step = flow.queued_mut(&owner, &step_id)?;
            check_step(&description, &stop_condition)?;
            if step.description.as_ref() == Some(&description)
                && step.stop_condition.as_ref() == Some(&stop_condition)
            {
                return Ok(false);
            }
            step.revise(&time)?;
            step.description = Some(description);
            step.stop_condition = Some(stop_condition);
        }
        FlowChange::Reorder { step_ids } => return flow.reorder(&owner, &step_ids, &time),
        FlowChange::SetStatus {
            step_id,
            status,
            blocked_reason,
        } => {
            return set_status(
                workspace,
                &owner,
                step_id.as_deref(),
                status,
                blocked_reason,
                &time,
            );
        }
        FlowChange::MakeCurrent { step_id } => make_current(workspace, &owner, &step_id, &time)?,
        FlowChange::AddReference { label, location } => {
            check_reference(&label, &location)?;
            flow.references.push(FlowReference {
                id: new_id(),
                objective_id: owner,
                label,
                location,
                revision: 1,
                created_at: time.clone(),
                updated_at: time,
            });
        }
        FlowChange::EditReference {
            reference_id,
            label,
            location,
        } => {
            let link = flow
                .references
                .iter_mut()
                .find(|r| r.id == reference_id && r.objective_id == owner)
                .ok_or_else(|| CommandError::invalid("Choose a reference from this objective."))?;
            check_reference(&label, &location)?;
            if link.label == label && link.location == location {
                return Ok(false);
            }
            link.revision = next_revision(link.revision)?;
            link.updated_at = time;
            link.label = label;
            link.location = location;
        }
        FlowChange::RemoveReference { reference_id } => {
            let index = flow
                .references
                .iter()
                .position(|r| r.id == reference_id && r.objective_id == owner)
                .ok_or_else(|| CommandError::invalid("Choose a reference from this objective."))?;
            flow.references.remove(index);
        }
    }
    Ok(true)
}
