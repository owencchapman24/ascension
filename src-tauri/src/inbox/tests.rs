use super::*;
use crate::daily::{ObjectiveStatus, SetObjectiveStatusInput};
use crate::progress::{CriterionState, LockCriterionInput};
use crate::service::WorkspaceService;
use std::path::Path;

fn open(dir: &Path) -> WorkspaceService {
    WorkspaceService::open(&dir.join("work.sqlite3"), &dir.join("backups")).unwrap()
}

fn restore_bytes(service: &mut WorkspaceService, bytes: &[u8]) -> Workspace {
    let preview = service
        .preview_import(bytes, "synthetic.json".into())
        .unwrap();
    service
        .restore_import(RestoreInput {
            token: preview.token,
            expected_generation: preview.generation,
        })
        .unwrap()
        .workspace
}

fn seeded(dir: &Path) -> WorkspaceService {
    let mut service = open(dir);
    restore_bytes(
        &mut service,
        include_bytes!("../../../contracts/fixtures/sample-v1.json"),
    );
    service
}

fn request(w: &Workspace) -> CreateCaptureInput {
    CreateCaptureInput {
        expected_generation: w.generation.clone(),
        command_id: new_id(),
        text: "  Check the model’s dimensions 📐  ".into(),
    }
}

fn promotion(saved: &CaptureResult) -> PromoteCaptureInput {
    PromoteCaptureInput {
        expected_generation: saved.workspace.generation.clone(),
        command_id: new_id(),
        capture_id: saved.capture.id.clone(),
        project_id: saved.workspace.projects[0].id.clone(),
        title: "Check model dimensions".into(),
        criterion: "A table lists the width and height of both models.".into(),
    }
}

fn update_input(saved: &CaptureResult, change: CaptureChange) -> UpdateCaptureInput {
    UpdateCaptureInput {
        expected_generation: saved.workspace.generation.clone(),
        capture_id: saved.capture.id.clone(),
        change,
    }
}

// Every ordinary capture change may touch this item and the generation only.
fn change(
    service: &mut WorkspaceService,
    saved: &CaptureResult,
    change: CaptureChange,
) -> CaptureResult {
    let input = update_input(saved, change);
    let result = service.update_capture(input.clone()).unwrap();
    let mut expected = saved.workspace.clone();
    assert_ne!(result.workspace.generation, expected.generation);
    expected.generation.clone_from(&result.workspace.generation);
    let row = expected
        .inbox
        .captures
        .iter_mut()
        .find(|c| c.id == saved.capture.id)
        .unwrap();
    match &input.change {
        CaptureChange::Edit { text } => row.text.clone_from(text),
        CaptureChange::Complete { completed } => row.completed = *completed,
        CaptureChange::Archive { archived } => row.archived = *archived,
        CaptureChange::Link { objective_id } => row.linked_objective_id.clone_from(objective_id),
    }
    row.revision += 1;
    validate_timestamp(&result.capture.updated_at).unwrap();
    row.updated_at.clone_from(&result.capture.updated_at);
    assert_eq!(result.capture, *row);
    assert_eq!(result.workspace, expected);
    // Repeating the same disposition against the latest generation is a no-op.
    let repeated = service
        .update_capture(UpdateCaptureInput {
            expected_generation: expected.generation.clone(),
            ..input
        })
        .unwrap();
    assert_eq!(repeated.workspace, expected);
    assert_eq!(repeated.capture, result.capture);
    result
}

#[test]
fn standalone_capture_preserves_exact_text_and_distinguishes_intentional_duplicates() {
    let dir = tempfile::tempdir().unwrap();
    let mut service = open(dir.path());
    let mut initial = service.load_workspace().unwrap();
    assert!(initial.projects.is_empty());
    let input = request(&initial);
    let first = service.create_capture(input.clone()).unwrap();
    let row = &first.capture;
    valid_id(&row.id).unwrap();
    validate_timestamp(&row.created_at).unwrap();
    assert_ne!(row.id, input.command_id);
    assert_eq!(row.create_command_id, input.command_id);
    assert_eq!(row.original_text, input.text);
    assert_eq!(row.text, input.text);
    assert_eq!(row.revision, 1);
    assert_eq!(row.created_at, row.updated_at);
    assert!(!row.completed && !row.archived);
    assert!(row.linked_objective_id.is_none() && row.promoted_objective_id.is_none());
    assert!(row.promotion_command_id.is_none());
    assert_eq!(first.workspace.inbox.captures, std::slice::from_ref(row));
    assert_eq!(first.workspace.inbox.commands.len(), 1);
    assert_ne!(initial.generation, first.workspace.generation);
    initial.generation.clone_from(&first.workspace.generation);
    initial.inbox.clone_from(&first.workspace.inbox);
    assert_eq!(first.workspace, initial);
    assert_eq!(service.create_capture(input).unwrap().workspace, initial);
    let second = service.create_capture(request(&initial)).unwrap();
    assert_eq!(second.capture.text, row.text);
    assert_ne!(second.capture.id, row.id);
    assert_eq!(second.workspace.inbox.captures.len(), 2);
    assert_eq!(second.workspace.inbox.commands.len(), 2);
}

#[test]
fn edits_completion_and_archive_are_independent_reversible_and_generation_checked() {
    use CaptureChange::*;
    let dir = tempfile::tempdir().unwrap();
    let mut service = open(dir.path());
    let first = service
        .create_capture(request(&service.load_workspace().unwrap()))
        .unwrap();
    let stale = update_input(&first, Complete { completed: false });
    let saved = change(
        &mut service,
        &first,
        Edit {
            text: "Use the larger model.".into(),
        },
    );
    assert_eq!(service.update_capture(stale).unwrap_err().code, "conflict");
    let saved = change(&mut service, &saved, Archive { archived: true });
    assert!(!saved.capture.completed);
    for blocked in [
        Edit {
            text: "Unexpected edit".into(),
        },
        Complete { completed: true },
        Link { objective_id: None },
    ] {
        assert_eq!(
            service
                .update_capture(update_input(&saved, blocked))
                .unwrap_err()
                .code,
            "invalid_input"
        );
    }
    assert_eq!(service.load_workspace().unwrap(), saved.workspace);
    let saved = change(&mut service, &saved, Archive { archived: false });
    let saved = change(&mut service, &saved, Complete { completed: true });
    let saved = change(&mut service, &saved, Archive { archived: true });
    let saved = change(&mut service, &saved, Archive { archived: false });
    assert!(saved.capture.completed);
    let saved = change(&mut service, &saved, Complete { completed: false });
    assert_eq!(saved.capture.original_text, first.capture.text);
    assert_eq!(saved.capture.revision, 8);
    drop(service);
    assert_eq!(open(dir.path()).load_workspace().unwrap(), saved.workspace);
}

#[test]
fn archived_destination_keeps_its_link_and_can_be_unlinked_without_reactivation() {
    use CaptureChange::Link;
    let dir = tempfile::tempdir().unwrap();
    let mut service = seeded(dir.path());
    let before = service.load_workspace().unwrap();
    let id = before
        .objectives
        .iter()
        .find(|o| Some(&o.id) != before.selected_objective_id.as_ref())
        .unwrap()
        .id
        .clone();
    let saved = service.create_capture(request(&before)).unwrap();
    let link = Link {
        objective_id: Some(id.clone()),
    };
    let mut linked = change(&mut service, &saved, link.clone());
    assert_eq!(
        service
            .promote_capture(promotion(&linked))
            .unwrap_err()
            .code,
        "invalid_input"
    );
    linked.workspace = service
        .set_objective_status(SetObjectiveStatusInput {
            expected_generation: linked.workspace.generation.clone(),
            objective_id: id.clone(),
            status: ObjectiveStatus::Archived,
        })
        .unwrap();
    assert_eq!(linked.workspace.inbox.captures[0], linked.capture);
    assert_eq!(linked.capture.linked_objective_id.as_ref(), Some(&id));
    let unlinked = change(&mut service, &linked, Link { objective_id: None });
    let relinked = change(&mut service, &unlinked, link);
    assert_eq!(
        relinked.workspace.selected_objective_id,
        before.selected_objective_id
    );
    assert_eq!(relinked.workspace.objectives, before.objectives);
    assert_eq!(relinked.workspace.progress, before.progress);
    assert_eq!(relinked.workspace.actions, before.actions);
    assert_eq!(relinked.workspace.notes, before.notes);
    assert!(
        relinked
            .workspace
            .daily
            .objectives
            .iter()
            .any(|o| o.objective_id == id && o.status == ObjectiveStatus::Archived)
    );
}

#[test]
fn promotion_appends_one_active_draft_without_focus_change_credit_or_prior_slot_changes() {
    let dir = tempfile::tempdir().unwrap();
    let mut service = seeded(dir.path());
    let w = service.load_workspace().unwrap();
    let prior = &w.progress.criteria[0];
    let locked = service
        .lock_criterion(LockCriterionInput {
            expected_generation: w.generation,
            parent_id: prior.parent_id.clone(),
            criterion_lineage_id: prior.criterion_lineage_id.clone(),
            criterion_version: prior.criterion_version,
        })
        .unwrap();
    let created = service.create_capture(request(&locked)).unwrap();
    let input = promotion(&created);
    let result = service.promote_capture(input.clone()).unwrap();
    let id = result.capture.promoted_objective_id.as_ref().unwrap();
    assert_eq!(
        result.capture.promotion_command_id.as_ref(),
        Some(&input.command_id)
    );
    assert_eq!(result.capture.revision, 2);
    assert!(!result.capture.completed && !result.capture.archived);
    assert_eq!(result.workspace.inbox.commands.len(), 2);
    let w = &result.workspace;
    assert_eq!(w.selected_objective_id, locked.selected_objective_id);
    assert_eq!(w.objectives.len(), locked.objectives.len() + 1);
    let objective = w.objectives.iter().find(|o| &o.id == id).unwrap();
    assert_eq!(objective.project_id, input.project_id);
    assert_eq!(objective.title, input.title);
    assert_eq!(objective.criterion, input.criterion);
    let plan = w
        .daily
        .objectives
        .iter()
        .find(|o| &o.objective_id == id)
        .unwrap();
    assert_eq!(plan.status, ObjectiveStatus::Active);
    assert_eq!(plan.priority as usize, locked.objectives.len());
    let parent = w
        .progress
        .parents
        .iter()
        .find(|p| &p.parent_id == id)
        .unwrap();
    assert_eq!(parent.provenance, "local_created");
    assert_eq!(parent.lifetime_budget_bc, 4);
    let slot = w
        .progress
        .slots
        .iter()
        .find(|s| &s.parent_id == id)
        .unwrap();
    assert!(!slot.allocation_locked);
    assert_eq!(slot.allocation_bc, 4);
    let criterion = w
        .progress
        .criteria
        .iter()
        .find(|c| &c.parent_id == id)
        .unwrap();
    assert_eq!(criterion.state, CriterionState::Draft);
    assert_eq!(criterion.reward_slot_id, slot.id);
    assert_eq!(criterion.description, input.criterion);
    assert!(criterion.locked_at.is_none());
    assert!(w.progress.ledger.is_empty() && w.progress.grants.is_empty());
    assert_eq!(w.progress.wallet_bc, 0);
    // Remove just the new draft's rows. All earlier entitlements, evidence,
    // selection, saved Work, study and World history must match exactly.
    let mut prior_state = w.clone();
    assert_eq!(
        prior_state.progress.record_count(),
        locked.progress.record_count() + 3
    );
    prior_state.objectives.retain(|o| &o.id != id);
    prior_state
        .daily
        .objectives
        .retain(|o| &o.objective_id != id);
    prior_state.progress.parents.retain(|p| &p.parent_id != id);
    prior_state.progress.slots.retain(|s| &s.parent_id != id);
    prior_state.progress.criteria.retain(|c| &c.parent_id != id);
    prior_state.progress.registry_revision = locked.progress.registry_revision;
    prior_state.generation.clone_from(&locked.generation);
    prior_state.inbox = InboxState::default();
    assert_eq!(prior_state, locked);
    assert_eq!(
        service
            .update_capture(update_input(
                &result,
                CaptureChange::Link { objective_id: None }
            ))
            .unwrap_err()
            .code,
        "invalid_input"
    );
    assert_eq!(service.load_workspace().unwrap(), *w);
}

#[test]
fn exact_replay_after_edit_restart_and_restore_returns_current_row_and_original_destination() {
    let dir = tempfile::tempdir().unwrap();
    let mut service = seeded(dir.path());
    let input = request(&service.load_workspace().unwrap());
    let created = service.create_capture(input.clone()).unwrap();
    let promote = promotion(&created);
    let saved = service.promote_capture(promote.clone()).unwrap();
    let objective_id = saved.capture.promoted_objective_id.clone().unwrap();
    let saved = change(
        &mut service,
        &saved,
        CaptureChange::Edit {
            text: "Keep model notes.".into(),
        },
    );
    let saved = change(
        &mut service,
        &saved,
        CaptureChange::Archive { archived: true },
    );
    let current = service
        .update_objective(UpdateObjectiveInput {
            expected_generation: saved.workspace.generation,
            id: objective_id.clone(),
            title: "Updated title".into(),
            criterion: "Both dimensions are listed in centimetres.".into(),
        })
        .unwrap();
    let before = service.export_bytes().unwrap();
    drop(service);
    let mut reopened = open(dir.path());
    assert_eq!(reopened.load_workspace().unwrap(), current);
    let destination = tempfile::tempdir().unwrap();
    let mut restored = open(destination.path());
    let recovered = restore_bytes(&mut restored, &before);
    assert_ne!(recovered.generation, current.generation);
    for (service, expected) in [(&mut reopened, current), (&mut restored, recovered)] {
        let create_replay = service.create_capture(input.clone()).unwrap();
        assert_eq!(create_replay.capture, saved.capture);
        assert_eq!(create_replay.workspace, expected);
        let promotion_replay = service.promote_capture(promote.clone()).unwrap();
        assert_eq!(promotion_replay.capture, saved.capture);
        assert_eq!(
            promotion_replay.capture.promoted_objective_id.as_ref(),
            Some(&objective_id)
        );
        assert_eq!(promotion_replay.workspace, expected);
        assert_eq!(service.export_bytes().unwrap(), before);
    }
}

#[test]
fn command_ids_bind_original_generation_operation_and_payload_and_block_repeat_promotion() {
    let dir = tempfile::tempdir().unwrap();
    let mut service = seeded(dir.path());
    let input = request(&service.load_workspace().unwrap());
    let created = service.create_capture(input.clone()).unwrap();
    let promote = promotion(&created);
    let saved = service.promote_capture(promote.clone()).unwrap();
    let current = &saved.workspace;
    for changed in [
        CreateCaptureInput {
            text: "Different text".into(),
            ..input.clone()
        },
        CreateCaptureInput {
            expected_generation: current.generation.clone(),
            ..input.clone()
        },
        CreateCaptureInput {
            command_id: promote.command_id.clone(),
            expected_generation: promote.expected_generation.clone(),
            ..input
        },
    ] {
        assert_eq!(
            service.create_capture(changed).unwrap_err().code,
            "command_conflict"
        );
    }
    for changed in [
        PromoteCaptureInput {
            capture_id: new_id(),
            ..promote.clone()
        },
        PromoteCaptureInput {
            title: "Different title".into(),
            ..promote.clone()
        },
        PromoteCaptureInput {
            criterion: "Different criterion".into(),
            ..promote.clone()
        },
        PromoteCaptureInput {
            project_id: current.projects[1].id.clone(),
            ..promote.clone()
        },
        PromoteCaptureInput {
            expected_generation: current.generation.clone(),
            ..promote.clone()
        },
    ] {
        assert_eq!(
            service.promote_capture(changed).unwrap_err().code,
            "command_conflict"
        );
    }
    assert_eq!(
        service
            .promote_capture(PromoteCaptureInput {
                expected_generation: current.generation.clone(),
                command_id: new_id(),
                ..promote
            })
            .unwrap_err()
            .code,
        "invalid_input"
    );
    for id in [&saved.capture.id, &current.projects[0].id] {
        let duplicate = CreateCaptureInput {
            command_id: id.clone(),
            ..request(current)
        };
        assert!(service.create_capture(duplicate).is_err());
    }
    assert_eq!(service.load_workspace().unwrap(), *current);
}
