use crate::progress::ProgressState;
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

// Additive planning rows must not make a previously valid Stage 4 workspace
// unmigratable. Older envelopes retain their original limits.
pub const LEGACY_MAX_IMPORT_BYTES: usize = 10 * 1024 * 1024;
pub const LEGACY_MAX_RECORDS: usize = 10_000;
pub const MAX_IMPORT_BYTES: usize = 12 * 1024 * 1024;
pub const MAX_RECORDS: usize = 12_500;

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct CommandError {
    pub code: String,
    pub message: String,
}

impl CommandError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
    pub fn invalid(message: &str) -> Self {
        Self::new("invalid_input", message)
    }
    pub fn storage() -> Self {
        Self::new(
            "storage_error",
            "The local workspace could not be read or saved. Your existing records were not replaced.",
        )
    }
    pub fn conflict() -> Self {
        Self::new(
            "conflict",
            "The saved workspace changed. Reload it and review your input before trying again.",
        )
    }
    pub fn backup() -> Self {
        Self::new(
            "backup_failed",
            "A recovery backup could not be saved. Your existing records were not replaced.",
        )
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}
impl std::error::Error for CommandError {}

macro_rules! record {
    ($name:ident { $($field:ident : $ty:ty),* $(,)? }) => {
        #[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
        #[serde(deny_unknown_fields)]
        pub struct $name {
            pub id: String,
            pub revision: u32,
            pub created_at: String,
            pub updated_at: String,
            $(pub $field: $ty,)*
        }
    };
}
record!(Project { title: String });
record!(Objective {
    project_id: String,
    title: String,
    criterion: String
});
record!(NextAction {
    objective_id: String,
    description: String,
    stop_condition: String
});
record!(ResumptionNote {
    objective_id: String,
    text: String
});

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Workspace {
    pub generation: String,
    pub selected_objective_id: Option<String>,
    pub projects: Vec<Project>,
    pub objectives: Vec<Objective>,
    pub actions: Vec<NextAction>,
    pub notes: Vec<ResumptionNote>,
    pub progress: ProgressState,
    #[serde(serialize_with = "crate::study::serialize_view")]
    pub study: crate::study::StudyState,
    pub world: crate::world::WorldState,
    pub daily: crate::daily::DailyState,
    pub inbox: crate::inbox::InboxState,
    pub flow: crate::flow::FlowState,
    pub routines: crate::routines::RoutineState,
    pub identity: crate::identity::IdentityState,
}

impl Workspace {
    /// Preview and the locked replacement transaction must enforce the same
    /// restrictions. Use the original envelope version, before upgrading it.
    pub(crate) fn ensure_can_restore(&self, source_schema: u32) -> Result<(), CommandError> {
        let message = if source_schema < 9 && self.identity.steward.is_some() {
            "An older export cannot replace your steward. Choose a complete Stage 4.8 export."
        } else if source_schema < 8 && self.routines.record_count() > 0 {
            "An older export cannot replace routines or their history. Choose a complete Stage 4.7 export."
        } else if source_schema < 7 && self.flow.record_count() > 0 {
            "An older export cannot replace Project Flow actions or references. Choose a complete Stage 4.6B export."
        } else if source_schema < 6 && self.inbox.record_count() > 0 {
            "An older export cannot replace capture history. Choose a complete Stage 4.6A export."
        } else if source_schema < 4 && self.world.has_history() {
            "An older export cannot replace River Reach history or its accounting. Choose a complete Stage 4 export."
        } else if source_schema < 3 && self.study.record_count() > 0 {
            "An older export cannot replace opportunity or study history. Choose a complete Stage 3c export."
        } else if source_schema == 1 && !self.progress.grants.is_empty() {
            "A legacy v1 export cannot replace earned reward history. Choose a complete Stage 3b export."
        } else if source_schema < 5 && self.daily.has_history(&self.objectives) {
            "An older export cannot replace objective organization or checkpoint history. Choose a complete Stage 4.5 export."
        } else {
            return Ok(());
        };
        Err(CommandError::new("unsafe_legacy_import", message))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecordSet {
    pub format: String,
    pub schema_version: u32,
    // A missing selection is malformed, even though an explicitly null one is valid.
    #[serde(deserialize_with = "required_nullable")]
    pub selected_objective_id: Option<String>,
    pub projects: Vec<Project>,
    pub objectives: Vec<Objective>,
    pub actions: Vec<NextAction>,
    pub notes: Vec<ResumptionNote>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub progress: Option<ProgressState>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub study: Option<crate::study::StudyState>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub world: Option<crate::world::WorldState>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daily: Option<crate::daily::DailyState>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_state"
    )]
    pub inbox: Option<crate::inbox::InboxState>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_state"
    )]
    pub flow: Option<crate::flow::FlowState>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_state"
    )]
    pub routines: Option<crate::routines::RoutineState>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::identity::present_identity"
    )]
    pub identity: Option<crate::identity::IdentityState>,
}

// Older envelopes omit newer fields entirely. Reject an explicit null.
fn present_state<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

pub(crate) fn required_nullable<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    Option::<String>::deserialize(deserializer)
}

impl From<&Workspace> for RecordSet {
    fn from(workspace: &Workspace) -> Self {
        Self {
            format: "ascension-records".into(),
            schema_version: 9,
            selected_objective_id: workspace.selected_objective_id.clone(),
            projects: workspace.projects.clone(),
            objectives: workspace.objectives.clone(),
            actions: workspace.actions.clone(),
            notes: workspace.notes.clone(),
            progress: Some(workspace.progress.clone()),
            study: Some(workspace.study.clone()),
            world: Some(workspace.world.clone()),
            daily: Some(workspace.daily.clone()),
            inbox: Some(workspace.inbox.clone()),
            flow: Some(workspace.flow.clone()),
            routines: Some(workspace.routines.clone()),
            identity: Some(workspace.identity.clone()),
        }
    }
}

impl RecordSet {
    pub fn upgrade_legacy(&mut self) {
        if self.schema_version == 1 && self.progress.is_none() {
            self.progress = Some(crate::progress::from_legacy(&self.objectives));
            self.schema_version = 2;
        }
        if self.schema_version == 2 && self.study.is_none() {
            self.study = Some(crate::study::StudyState::default());
            self.schema_version = 3;
        }
        if self.schema_version == 3 && self.world.is_none() {
            self.world = Some(crate::world::WorldState::default());
            self.schema_version = 4;
        }
        if self.schema_version == 4 && self.daily.is_none() {
            self.daily = Some(crate::daily::from_legacy(&self.objectives));
            self.schema_version = 5;
        }
        if self.schema_version == 5 && self.inbox.is_none() {
            self.inbox = Some(crate::inbox::InboxState::default());
            self.schema_version = 6;
        }
        if self.schema_version == 6 && self.flow.is_none() {
            self.flow = Some(crate::flow::FlowState::default());
            self.schema_version = 7;
        }
        if self.schema_version == 7 && self.routines.is_none() {
            self.routines = Some(crate::routines::RoutineState::default());
            self.schema_version = 8;
        }
        if self.schema_version == 8 && self.identity.is_none() {
            self.identity = Some(crate::identity::IdentityState::default());
            self.schema_version = 9;
        }
    }
    pub fn normalize(&mut self) {
        self.projects.sort_by(|a, b| a.id.cmp(&b.id));
        self.objectives.sort_by(|a, b| a.id.cmp(&b.id));
        self.actions.sort_by(|a, b| a.id.cmp(&b.id));
        self.notes.sort_by(|a, b| a.id.cmp(&b.id));
        if let Some(study) = &mut self.study {
            study.normalize();
        }
        if let Some(progress) = &mut self.progress {
            progress.normalize();
        }
        if let Some(world) = &mut self.world {
            world.normalize();
        }
        if let Some(daily) = &mut self.daily {
            daily.normalize();
        }
        if let Some(inbox) = &mut self.inbox {
            inbox.normalize();
        }
        if let Some(flow) = &mut self.flow {
            flow.normalize();
        }
        if let Some(routines) = &mut self.routines {
            routines.normalize();
        }
    }
    pub fn into_workspace(self, generation: String) -> Workspace {
        Workspace {
            generation,
            selected_objective_id: self.selected_objective_id,
            projects: self.projects,
            objectives: self.objectives,
            actions: self.actions,
            notes: self.notes,
            progress: self.progress.unwrap_or_default(),
            study: self.study.unwrap_or_default(),
            world: self.world.unwrap_or_default(),
            daily: self.daily.unwrap_or_default(),
            inbox: self.inbox.unwrap_or_default(),
            flow: self.flow.unwrap_or_default(),
            routines: self.routines.unwrap_or_default(),
            identity: self.identity.unwrap_or_default(),
        }
    }
}

macro_rules! input {
    ($name:ident { $($field:ident : $ty:ty),* $(,)? }) => {
        #[derive(Clone, Debug, Deserialize)]
        #[serde(deny_unknown_fields)]
        pub struct $name { pub expected_generation: String, $(pub $field: $ty,)* }
    };
}
input!(CreateProjectInput { title: String });
input!(UpdateProjectInput {
    id: String,
    title: String
});
input!(CreateObjectiveInput {
    project_id: String,
    title: String,
    criterion: String
});
input!(UpdateObjectiveInput {
    id: String,
    title: String,
    criterion: String
});

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SelectObjectiveInput {
    pub expected_generation: String,
    #[serde(deserialize_with = "required_nullable")]
    pub id: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SaveWorkInput {
    pub expected_generation: String,
    pub objective_id: String,
    pub description: String,
    pub stop_condition: String,
    #[serde(deserialize_with = "required_nullable")]
    pub note: Option<String>,
}
input!(RestoreInput { token: String });

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct RecordCounts {
    pub projects: usize,
    pub objectives: usize,
    pub actions: usize,
    pub notes: usize,
    pub criteria: usize,
    pub evidence: usize,
    pub snapshots: usize,
    pub acceptances: usize,
    pub corrections: usize,
    pub grants: usize,
    pub ledger: usize,
    pub commands: usize,
    pub wallet_bc: u32,
    pub opportunities: usize,
    pub assignments: usize,
    pub outcome_events: usize,
    pub study_manifests: usize,
    pub schedule_epochs: usize,
    pub exposures: usize,
    pub burdens: usize,
    pub reflections: usize,
    pub world_commands: usize,
    pub world_spends: usize,
    pub world_buildings: usize,
    pub world_reserved_bc: u32,
    pub world_spent_bc: u32,
    pub world_funded_sites: u32,
    pub world_endings: usize,
    pub objective_planning: usize,
    pub checkpoints: usize,
    pub checkpoint_commands: usize,
    pub captures: usize,
    pub capture_commands: usize,
    pub flow_steps: usize,
    pub flow_references: usize,
    pub routine_definitions: usize,
    pub routine_occurrences: usize,
    pub stewards: usize,
}
impl From<&Workspace> for RecordCounts {
    fn from(workspace: &Workspace) -> Self {
        Self {
            projects: workspace.projects.len(),
            objectives: workspace.objectives.len(),
            actions: workspace.actions.len(),
            notes: workspace.notes.len(),
            criteria: workspace.progress.criteria.len(),
            evidence: workspace.progress.evidence.len(),
            snapshots: workspace.progress.snapshots.len(),
            acceptances: workspace.progress.acceptances.len(),
            corrections: workspace.progress.corrections.len(),
            grants: workspace.progress.grants.len(),
            ledger: workspace.progress.ledger.len(),
            commands: workspace.progress.commands.len(),
            wallet_bc: workspace.progress.wallet_bc,
            opportunities: workspace.study.opportunities.len(),
            assignments: workspace.study.assignments.len(),
            outcome_events: workspace.study.outcomes.len(),
            study_manifests: workspace.study.manifests.len(),
            schedule_epochs: workspace.study.epochs.len(),
            exposures: workspace.study.exposures.len(),
            burdens: workspace.study.burdens.len(),
            reflections: workspace.study.reflections.len(),
            world_commands: workspace.world.commands.len(),
            world_spends: workspace.world.spending.len(),
            world_buildings: workspace
                .world
                .chapter
                .as_ref()
                .map_or(0, |chapter| chapter.layout.len()),
            world_reserved_bc: workspace
                .world
                .chapter
                .as_ref()
                .and_then(|chapter| chapter.queue.as_ref())
                .map_or(0, |queue| queue.reserved_bc),
            world_spent_bc: workspace
                .world
                .spending
                .iter()
                .map(|spend| spend.amount_bc)
                .sum(),
            world_funded_sites: workspace
                .world
                .chapter
                .as_ref()
                .map_or(0, |chapter| chapter.funded_site_count),
            world_endings: usize::from(
                workspace
                    .world
                    .chapter
                    .as_ref()
                    .is_some_and(|chapter| chapter.completion.is_some()),
            ),
            objective_planning: workspace.daily.objectives.len(),
            checkpoints: workspace.daily.checkpoints.len(),
            checkpoint_commands: workspace.daily.commands.len(),
            captures: workspace.inbox.captures.len(),
            capture_commands: workspace.inbox.commands.len(),
            flow_steps: workspace.flow.steps.len(),
            flow_references: workspace.flow.references.len(),
            routine_definitions: workspace.routines.definitions.len(),
            routine_occurrences: workspace.routines.occurrences.len(),
            stewards: workspace.identity.steward.iter().len(),
        }
    }
}
#[derive(Clone, Debug, Serialize)]
pub struct ImportPreview {
    pub token: String,
    pub generation: String,
    pub file_name: String,
    pub current_counts: RecordCounts,
    pub incoming_counts: RecordCounts,
    pub schema_version: u32,
    pub warning: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct RestoreResult {
    pub workspace: Workspace,
    pub backup_created: bool,
    pub unchanged: bool,
}

pub(crate) fn new_id() -> String {
    Uuid::new_v4().to_string()
}
pub(crate) fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
pub(crate) fn next_revision(revision: u32) -> Result<u32, CommandError> {
    revision
        .checked_add(1)
        .ok_or_else(|| CommandError::invalid("This record has reached its revision limit."))
}
pub(crate) fn valid_id(id: &str) -> Result<(), CommandError> {
    if Uuid::parse_str(id).is_ok_and(|value| value.to_string() == id) {
        Ok(())
    } else {
        Err(CommandError::invalid(
            "An identifier is not a canonical UUID.",
        ))
    }
}
pub(crate) fn text(value: &str, max: usize, field: &str) -> Result<(), CommandError> {
    if value.trim().is_empty() || value.contains('\0') || value.chars().count() > max {
        Err(CommandError::invalid(&format!(
            "{field} is required, must not contain a null character, and must be at most {max} characters."
        )))
    } else {
        Ok(())
    }
}
fn metadata(
    id: &str,
    revision: u32,
    created_at: &str,
    updated_at: &str,
    ids: &mut HashSet<String>,
) -> Result<(), CommandError> {
    valid_id(id)?;
    if !ids.insert(id.to_owned()) {
        return Err(CommandError::invalid("Record IDs must be unique."));
    }
    if revision == 0 {
        return Err(CommandError::invalid(
            "Record revisions must be positive integers.",
        ));
    }
    for timestamp in [created_at, updated_at] {
        validate_timestamp(timestamp)?;
    }
    Ok(())
}
pub(crate) fn validate_timestamp(timestamp: &str) -> Result<(), CommandError> {
    let parsed = DateTime::parse_from_rfc3339(timestamp).map_err(|_| {
        CommandError::invalid(
            "Record timestamps must be UTC timestamps with millisecond precision.",
        )
    })?;
    if parsed
        .with_timezone(&Utc)
        .to_rfc3339_opts(SecondsFormat::Millis, true)
        != timestamp
    {
        return Err(CommandError::invalid(
            "Record timestamps must be UTC timestamps with millisecond precision.",
        ));
    }
    Ok(())
}

// Checkpoints, captures, receipts, Project Flow, routines and the steward share the record
// namespace. Include nested World identities without re-serializing these rows.
fn validate_history_ids(
    records: &RecordSet,
    daily: &crate::daily::DailyState,
    mut ids: HashSet<String>,
) -> Result<(), CommandError> {
    if daily.checkpoints.is_empty()
        && daily.commands.is_empty()
        && records.inbox.as_ref().is_none_or(|s| s.record_count() == 0)
        && records.flow.as_ref().is_none_or(|s| s.record_count() == 0)
        && records
            .routines
            .as_ref()
            .is_none_or(|s| s.record_count() == 0)
        && records
            .identity
            .as_ref()
            .is_none_or(|s| s.steward.is_none())
    {
        return Ok(());
    }
    fn collect(value: &serde_json::Value, ids: &mut HashSet<String>) {
        match value {
            serde_json::Value::Object(map) => {
                for (key, value) in map {
                    if key == "id" {
                        if let Some(id) = value.as_str() {
                            ids.insert(id.into());
                        }
                    } else {
                        collect(value, ids);
                    }
                }
            }
            serde_json::Value::Array(values) => {
                for v in values {
                    collect(v, ids);
                }
            }
            _ => {}
        }
    }

    let prior = serde_json::to_value((&records.progress, &records.study, &records.world))
        .map_err(|_| CommandError::storage())?;
    collect(&prior, &mut ids);
    let mut unique = |id: &String| {
        valid_id(id)?;
        if ids.insert(id.clone()) {
            Ok(())
        } else {
            Err(CommandError::invalid(
                "Capture, checkpoint and command IDs must be unique across records.",
            ))
        }
    };
    for row in &daily.checkpoints {
        unique(&row.id)?;
    }
    for row in &daily.commands {
        unique(&row.id)?;
    }
    if let Some(inbox) = &records.inbox {
        for row in &inbox.captures {
            unique(&row.id)?;
        }
        for row in &inbox.commands {
            unique(&row.id)?;
        }
    }
    if let Some(flow) = &records.flow {
        for step in &flow.steps {
            metadata(
                &step.id,
                step.revision,
                &step.created_at,
                &step.updated_at,
                &mut ids,
            )?;
        }
        for reference in &flow.references {
            metadata(
                &reference.id,
                reference.revision,
                &reference.created_at,
                &reference.updated_at,
                &mut ids,
            )?;
        }
    }
    if let Some(routines) = &records.routines {
        for row in &routines.definitions {
            metadata(
                &row.id,
                row.revision,
                &row.created_at,
                &row.updated_at,
                &mut ids,
            )?;
        }
        for row in &routines.occurrences {
            metadata(
                &row.id,
                row.revision,
                &row.created_at,
                &row.updated_at,
                &mut ids,
            )?;
        }
    }
    if let Some(steward) = records.identity.as_ref().and_then(|s| s.steward.as_ref()) {
        metadata(
            &steward.id,
            steward.revision,
            &steward.created_at,
            &steward.updated_at,
            &mut ids,
        )?;
        steward.validate()?;
    }
    Ok(())
}

pub(crate) fn validate_records(records: &RecordSet) -> Result<(), CommandError> {
    if !(1..=9).contains(&records.schema_version) {
        return Err(CommandError::new(
            "unsupported_schema",
            "This record schema version is not supported. Your saved workspace is unchanged.",
        ));
    }
    if records.format != "ascension-records" {
        return Err(CommandError::invalid(
            "This is not an Ascension record set.",
        ));
    }
    let legacy = records.schema_version <= 4;
    let max_records = if legacy {
        LEGACY_MAX_RECORDS
    } else {
        MAX_RECORDS
    };
    let max_bytes = if legacy {
        LEGACY_MAX_IMPORT_BYTES
    } else {
        MAX_IMPORT_BYTES
    };
    if (records.schema_version == 1 && records.progress.is_some())
        || (records.schema_version >= 2 && records.progress.is_none())
        || (records.schema_version < 3 && records.study.is_some())
        || (records.schema_version >= 3 && records.study.is_none())
        || (records.schema_version < 4 && records.world.is_some())
        || (records.schema_version >= 4 && records.world.is_none())
        || (records.schema_version < 5 && records.daily.is_some())
        || (records.schema_version >= 5 && records.daily.is_none())
        || (records.schema_version < 6 && records.inbox.is_some())
        || (records.schema_version >= 6 && records.inbox.is_none())
        || (records.schema_version < 7 && records.flow.is_some())
        || (records.schema_version >= 7 && records.flow.is_none())
        || (records.schema_version < 8 && records.routines.is_some())
        || (records.schema_version >= 8 && records.routines.is_none())
        || (records.schema_version < 9 && records.identity.is_some())
        || (records.schema_version == 9 && records.identity.is_none())
    {
        return Err(CommandError::invalid(
            "The record schema and complete progress state do not match.",
        ));
    }
    if records.projects.len()
        + records.objectives.len()
        + records.actions.len()
        + records.notes.len()
        + records
            .progress
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .study
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .world
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .daily
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .inbox
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .flow
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .routines
            .as_ref()
            .map_or(0, |state| state.record_count())
        + records
            .identity
            .as_ref()
            .map_or(0, |s| s.steward.iter().len())
        > max_records
    {
        return Err(CommandError::invalid(if legacy {
            "An older record set may contain at most 10,000 records."
        } else {
            "A workspace may contain at most 12,500 records."
        }));
    }
    let mut ids = HashSet::new();
    let mut projects = HashSet::new();
    for project in &records.projects {
        metadata(
            &project.id,
            project.revision,
            &project.created_at,
            &project.updated_at,
            &mut ids,
        )?;
        text(&project.title, 120, "Project title")?;
        projects.insert(project.id.as_str());
    }
    let mut objectives = HashSet::new();
    for objective in &records.objectives {
        metadata(
            &objective.id,
            objective.revision,
            &objective.created_at,
            &objective.updated_at,
            &mut ids,
        )?;
        if !projects.contains(objective.project_id.as_str()) {
            return Err(CommandError::invalid(
                "An objective references a missing project.",
            ));
        }
        text(&objective.title, 500, "Objective title")?;
        text(&objective.criterion, 2_000, "Criterion")?;
        objectives.insert(objective.id.as_str());
    }
    let mut action_parents = HashSet::new();
    for action in &records.actions {
        metadata(
            &action.id,
            action.revision,
            &action.created_at,
            &action.updated_at,
            &mut ids,
        )?;
        if !objectives.contains(action.objective_id.as_str()) {
            return Err(CommandError::invalid(
                "An action references a missing objective.",
            ));
        }
        if !action_parents.insert(action.objective_id.as_str()) {
            return Err(CommandError::invalid(
                "An objective may have only one action.",
            ));
        }
        text(&action.description, 2_000, "Next action")?;
        text(&action.stop_condition, 2_000, "Stop condition")?;
    }
    let mut note_parents = HashSet::new();
    for note in &records.notes {
        metadata(
            &note.id,
            note.revision,
            &note.created_at,
            &note.updated_at,
            &mut ids,
        )?;
        if !objectives.contains(note.objective_id.as_str()) {
            return Err(CommandError::invalid(
                "A note references a missing objective.",
            ));
        }
        if !note_parents.insert(note.objective_id.as_str()) {
            return Err(CommandError::invalid(
                "An objective may have only one note.",
            ));
        }
        text(&note.text, 8_000, "Resumption note")?;
    }
    if records
        .selected_objective_id
        .as_ref()
        .is_some_and(|id| !objectives.contains(id.as_str()))
    {
        return Err(CommandError::invalid(
            "The selected objective does not exist.",
        ));
    }
    if let Some(progress) = &records.progress {
        macro_rules! distinct_progress_ids {
            ($($field:ident),*) => { $(for record in &progress.$field {
                if ids.contains(&record.id) { return Err(CommandError::invalid("Record IDs must be unique across work and progress records.")); }
            })* };
        }
        distinct_progress_ids!(
            slots,
            criteria,
            evidence,
            validators,
            snapshots,
            acceptances,
            corrections,
            grants,
            ledger,
            audit,
            commands
        );
        crate::progress::validate(progress, &records.objectives)?;
    }
    if let Some(study) = &records.study {
        crate::study::validate(study, records)?;
    }
    if let Some(world) = &records.world {
        crate::world::validate(world, records)?;
    }
    if let Some(daily) = &records.daily {
        validate_history_ids(records, daily, ids)?;
        crate::daily::validate(daily, records)?;
    }
    if let Some(inbox) = &records.inbox {
        crate::inbox::validate(inbox, records)?;
    }
    if let Some(flow) = &records.flow {
        crate::flow::validate(flow, records)?;
    }
    if let Some(routines) = &records.routines {
        crate::routines::validate(routines)?;
    }
    if encoded_records(records)?.len() > max_bytes {
        return Err(CommandError::invalid(if legacy {
            "An older record set must fit within the 10 MiB export limit."
        } else {
            "The saved record set must fit within the 12 MiB export limit."
        }));
    }
    Ok(())
}

pub(crate) fn encoded_records(records: &RecordSet) -> Result<Vec<u8>, CommandError> {
    let bytes = serde_json::to_vec_pretty(records).map_err(|_| CommandError::storage())?;
    // A valid v5–v8 workspace can sit at the byte ceiling. Allow compact
    // JSON only if adding a mandatory empty section caused the overflow.
    // Earlier compact exports may themselves have come from a full-size v5.
    if bytes.len() <= MAX_IMPORT_BYTES {
        return Ok(bytes);
    }
    let mut previous = records.clone();
    match records.schema_version {
        9 if records
            .identity
            .as_ref()
            .is_some_and(|s| s.steward.is_none()) =>
        {
            previous.identity = None
        }
        8 if records
            .routines
            .as_ref()
            .is_some_and(|r| r.record_count() == 0) =>
        {
            previous.routines = None
        }
        7 if records.flow.as_ref().is_some_and(|f| f.record_count() == 0) => previous.flow = None,
        6 if records
            .inbox
            .as_ref()
            .is_some_and(|i| i.record_count() == 0) =>
        {
            previous.inbox = None
        }
        _ => return Ok(bytes),
    }
    previous.schema_version -= 1;
    if encoded_records(&previous)?.len() <= MAX_IMPORT_BYTES {
        return serde_json::to_vec(records).map_err(|_| CommandError::storage());
    }
    Ok(bytes)
}

pub(crate) fn parse_import(bytes: &[u8]) -> Result<(RecordSet, u32), CommandError> {
    if bytes.len() > MAX_IMPORT_BYTES {
        return Err(CommandError::new(
            "invalid_import",
            "The import file exceeds the 12 MiB limit.",
        ));
    }
    let mut records: RecordSet = serde_json::from_slice(bytes).map_err(|_| {
        CommandError::new(
            "invalid_import",
            "The file is not a complete, valid Ascension JSON record set.",
        )
    })?;
    if records.schema_version <= 4 && bytes.len() > LEGACY_MAX_IMPORT_BYTES {
        return Err(CommandError::new(
            "invalid_import",
            "An older import file exceeds its 10 MiB limit.",
        ));
    }
    validate_records(&records).map_err(|error| {
        if error.code == "unsupported_schema" {
            error
        } else {
            CommandError::new("invalid_import", &error.message)
        }
    })?;
    let source_schema = records.schema_version;
    records.upgrade_legacy();
    records.normalize();
    validate_records(&records)
        .map_err(|error| CommandError::new("invalid_import", &error.message))?;
    Ok((records, source_schema))
}
