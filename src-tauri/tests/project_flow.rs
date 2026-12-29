//! Project Flow through the public command boundary and real SQLite.
use ascension_lib::{
    daily::{ObjectiveStatus, RecordCheckpointInput, SetObjectiveStatusInput},
    domain::*,
    flow::{ChangeFlowInput, FlowChange, FlowStep, StepStatus},
    service::WorkspaceService,
    study::PlanOrdinaryOpportunityInput,
};
use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::{Arc, Barrier};
use tempfile::TempDir;
use uuid::Uuid;

fn open(dir: &TempDir) -> WorkspaceService {
    WorkspaceService::open(
        &dir.path().join("flow.sqlite3"),
        &dir.path().join("backups"),
    )
    .unwrap()
}
fn restore(service: &mut WorkspaceService, bytes: &[u8]) -> Workspace {
    let p = service.preview_import(bytes, "sample.json".into()).unwrap();
    service
        .restore_import(RestoreInput {
            token: p.token,
            expected_generation: p.generation,
        })
        .unwrap()
        .workspace
}
fn fixture() -> (TempDir, WorkspaceService, Workspace) {
    let dir = tempfile::tempdir().unwrap();
    let mut service = open(&dir);
    let w = restore(
        &mut service,
        include_bytes!("../../contracts/fixtures/sample-v1.json"),
    );
    (dir, service, w)
}
fn owner(w: &Workspace) -> String {
    w.selected_objective_id.clone().unwrap()
}
fn input(w: &Workspace, change: FlowChange) -> ChangeFlowInput {
    ChangeFlowInput {
        objective_id: owner(w),
        expected_generation: w.generation.clone(),
        change,
    }
}
fn apply(s: &mut WorkspaceService, w: &Workspace, change: FlowChange) -> Workspace {
    let saved = s.change_flow(input(w, change)).unwrap();
    assert_eq!(s.load_workspace().unwrap(), saved);
    saved
}
fn action(w: &Workspace) -> &NextAction {
    w.actions
        .iter()
        .find(|a| a.objective_id == owner(w))
        .unwrap()
}
fn current(w: &Workspace) -> &FlowStep {
    w.flow
        .steps
        .iter()
        .find(|r| r.current_action_id.as_ref() == Some(&action(w).id))
        .unwrap()
}
fn queue(w: &Workspace) -> Vec<&FlowStep> {
    let mut list: Vec<_> = w
        .flow
        .steps
        .iter()
        .filter(|r| r.objective_id == owner(w) && r.position.is_some())
        .collect();
    list.sort_by_key(|r| r.position);
    list
}
fn add(description: &str) -> FlowChange {
    FlowChange::AddStep {
        description: description.into(),
        stop_condition: "Diagram is labeled".into(),
    }
}
fn switch(id: &str) -> FlowChange {
    FlowChange::MakeCurrent { step_id: id.into() }
}
fn status(id: Option<&str>, status: StepStatus, reason: Option<&str>) -> FlowChange {
    FlowChange::SetStatus {
        step_id: id.map(String::from),
        status,
        blocked_reason: reason.map(String::from),
    }
}
fn checkpoint(w: &Workspace, description: &str) -> RecordCheckpointInput {
    RecordCheckpointInput {
        expected_generation: w.generation.clone(),
        command_id: Uuid::new_v4().to_string(),
        objective_id: owner(w),
        description: description.into(),
        stop_condition: action(w).stop_condition.clone(),
        note: "Listed the parts".into(),
        reference: Some("Sample parts sheet".into()),
        resumption_note: Some("Start on page 2".into()),
        supersedes: None,
        correction_reason: None,
    }
}

#[test]
fn switching_preserves_history_and_the_saved_action_through_edits_and_recovery() {
    let (dir, mut s, w) = fixture();
    let request = checkpoint(&w, &action(&w).description);
    let w = s.record_checkpoint(request.clone()).unwrap().workspace;
    let before = s
        .plan_ordinary_opportunity(PlanOrdinaryOpportunityInput {
            expected_generation: w.generation.clone(),
            objective_id: owner(&w),
            meaningful_start: "Find the first row".into(),
            timezone: "Etc/UTC".into(),
            cue_at: (Utc::now() + Duration::hours(2)).to_rfc3339_opts(SecondsFormat::Millis, true),
            available_minutes: 30,
        })
        .unwrap();
    assert!(before.flow.steps.is_empty());
    assert_eq!(
        apply(&mut s, &before, status(None, StepStatus::Ready, None)),
        before
    );
    let w = apply(&mut s, &before, add("Draw the plan"));
    let w = apply(&mut s, &w, add("Review the diagram"));
    let w = apply(
        &mut s,
        &w,
        status(None, StepStatus::Blocked, Some("Waiting for paper")),
    );
    let parked = current(&w).id.clone();
    let chosen = queue(&w)[1].id.clone();
    let w = apply(&mut s, &w, switch(&chosen));
    assert_eq!(action(&w).description, "Review the diagram");
    assert_eq!(action(&w).id, action(&before).id);
    assert_eq!(action(&w).created_at, action(&before).created_at);
    assert_eq!(action(&w).revision, action(&before).revision + 1);
    assert_eq!(current(&w).id, chosen);
    assert_eq!(current(&w).description, None);
    assert_eq!(current(&w).stop_condition, None);
    assert_eq!(queue(&w)[1].id, parked);
    assert_eq!(
        queue(&w)[1].blocked_reason.as_deref(),
        Some("Waiting for paper")
    );
    assert_eq!(
        queue(&w)[1].description.as_ref(),
        Some(&action(&before).description)
    );
    assert_eq!(w.notes, before.notes);
    assert_eq!(w.study, before.study);
    assert_eq!(w.daily, before.daily);
    assert_eq!(w.progress, before.progress);
    assert_eq!(w.world, before.world);
    assert_eq!(w.inbox, before.inbox);
    assert_eq!(w.selected_objective_id, before.selected_objective_id);
    assert_eq!(s.record_checkpoint(request).unwrap().workspace, w);
    let w = apply(&mut s, &w, status(None, StepStatus::Done, None));
    assert_eq!(action(&w).description, "Review the diagram");
    let w = s
        .save_work(SaveWorkInput {
            expected_generation: w.generation.clone(),
            objective_id: owner(&w),
            description: "Check the revised diagram".into(),
            stop_condition: "Two notes".into(),
            note: Some("Resume with page 2".into()),
        })
        .unwrap();
    assert_eq!(current(&w).status, StepStatus::Done);
    let w = s
        .record_checkpoint(checkpoint(&w, "Check both diagrams"))
        .unwrap()
        .workspace;
    let w = apply(&mut s, &w, status(Some(&parked), StepStatus::Ready, None));
    let w = apply(&mut s, &w, switch(&parked));
    assert_eq!(current(&w).id, parked);
    assert_eq!(action(&w).description, action(&before).description);
    assert_eq!(
        queue(&w)[1].description.as_deref(),
        Some("Check both diagrams")
    );
    assert_eq!(queue(&w)[1].status, StepStatus::Done);
    assert_eq!(w.progress, before.progress);
    assert_eq!(w.study, before.study);
    assert_eq!(w.daily.checkpoints[0], before.daily.checkpoints[0]);
    let bytes = s.export_bytes().unwrap();
    drop(s);
    assert_eq!(open(&dir).load_workspace().unwrap(), w);
    let other = tempfile::tempdir().unwrap();
    let mut fresh = open(&other);
    assert_eq!(
        RecordSet::from(&restore(&mut fresh, &bytes)),
        RecordSet::from(&w)
    );
    assert_eq!(fresh.export_bytes().unwrap(), bytes);
}

#[test]
fn first_action_is_explicit_and_closes_only_its_own_queue_gap() {
    let (_dir, mut s, w) = fixture();
    let w = apply(&mut s, &w, add("Other queue"));
    let first = w.flow.steps[0].clone();
    let mut w = s
        .create_objective(CreateObjectiveInput {
            expected_generation: w.generation,
            project_id: w.projects[0].id.clone(),
            title: "Practice sketch".into(),
            criterion: "Three shapes drawn".into(),
        })
        .unwrap();
    let before = w.clone();
    assert!(
        s.change_flow(input(&w, status(None, StepStatus::Done, None)))
            .is_err()
    );
    for label in ["A", "B", "C"] {
        w = apply(&mut s, &w, add(label));
    }
    assert_eq!(before.actions, w.actions);
    let ids: Vec<_> = queue(&w).iter().rev().map(|r| r.id.clone()).collect();
    let order = FlowChange::Reorder {
        step_ids: ids.clone(),
    };
    let w = apply(&mut s, &w, order.clone());
    assert_eq!(apply(&mut s, &w, order), w);
    let w = apply(&mut s, &w, switch(&ids[1]));
    assert_eq!(w.actions.len(), before.actions.len() + 1);
    assert_eq!(action(&w).revision, 1);
    assert_eq!(action(&w).description, "B");
    assert_eq!(queue(&w)[0].id, ids[0]);
    assert_eq!(queue(&w)[1].id, ids[2]);
    assert!(w.flow.steps.contains(&first));
    assert_eq!(w.progress, before.progress);
    let w = apply(
        &mut s,
        &w,
        FlowChange::EditStep {
            step_id: ids[0].clone(),
            description: "B".into(),
            stop_condition: "Diagram is labeled".into(),
        },
    );
    let w = apply(&mut s, &w, switch(&ids[0]));
    assert_eq!(action(&w).revision, 2);
    assert_eq!(current(&w).id, ids[0]);
    assert_eq!(queue(&w)[0].id, ids[1]);
}

#[test]
fn invalid_transitions_never_reassign_or_discard_steps() {
    let (_dir, mut s, w) = fixture();
    let w = apply(&mut s, &w, add("A"));
    let w = apply(&mut s, &w, add("B"));
    let a = queue(&w)[0].id.clone();
    let b = queue(&w)[1].id.clone();
    let w = apply(
        &mut s,
        &w,
        status(Some(&a), StepStatus::Blocked, Some("Awaiting labels")),
    );
    let w = apply(&mut s, &w, status(Some(&b), StepStatus::Done, None));
    let saved = s.export_bytes().unwrap();
    for change in [
        switch(&a),
        switch(&b),
        add("  "),
        add(&"a".repeat(2001)),
        status(Some(&a), StepStatus::Ready, Some("still blocked")),
        status(Some(&a), StepStatus::Blocked, None),
        status(Some(&a), StepStatus::Blocked, Some("  ")),
        status(Some(&b), StepStatus::Blocked, Some(&"x".repeat(501))),
        FlowChange::Reorder {
            step_ids: vec![a.clone(), a.clone()],
        },
        FlowChange::Reorder {
            step_ids: vec![a.clone()],
        },
        FlowChange::Reorder {
            step_ids: vec![b.clone(), owner(&w)],
        },
        FlowChange::AddReference {
            label: " ".into(),
            location: "Page two".into(),
        },
        FlowChange::AddReference {
            label: "Paper".into(),
            location: "a\0b".into(),
        },
    ] {
        assert_eq!(
            s.change_flow(input(&w, change)).unwrap_err().code,
            "invalid_input"
        );
    }
    let mut foreign = input(&w, status(Some(&a), StepStatus::Ready, None));
    foreign.objective_id = w.objectives[0].id.clone();
    assert_ne!(foreign.objective_id, owner(&w));
    assert!(s.change_flow(foreign).is_err());
    assert_eq!(s.export_bytes().unwrap(), saved);
    assert_eq!(s.load_workspace().unwrap(), w);
    let paused = s
        .set_objective_status(SetObjectiveStatusInput {
            expected_generation: w.generation.clone(),
            objective_id: owner(&w),
            status: ObjectiveStatus::Paused,
        })
        .unwrap();
    let mut stale_owner = input(&w, add("Cannot change an inactive objective"));
    stale_owner.expected_generation = paused.generation.clone();
    assert!(s.change_flow(stale_owner).is_err());
    assert_eq!(s.load_workspace().unwrap().flow, w.flow);
}

#[test]
fn references_are_owned_inert_text_and_duplicate_requests_are_safe() {
    let (dir, mut s, w) = fixture();
    let create = input(
        &w,
        FlowChange::AddReference {
            label: "Source".into(),
            location: "Example notebook, § 7".into(),
        },
    );
    let w = s.change_flow(create.clone()).unwrap();
    let reference_id = w.flow.references[0].id.clone();
    assert_eq!(s.change_flow(create).unwrap_err().code, "conflict");
    let mut second = open(&dir);
    let mut other = input(
        &w,
        FlowChange::RemoveReference {
            reference_id: reference_id.clone(),
        },
    );
    other.objective_id = w.objectives[0].id.clone();
    assert!(second.change_flow(other).is_err());
    let edit = FlowChange::EditReference {
        reference_id: reference_id.clone(),
        label: "Updated".into(),
        location: "https://example.invalid/outline".into(),
    };
    let w = apply(&mut s, &w, edit.clone());
    assert_eq!(apply(&mut s, &w, edit), w);
    assert_eq!(w.flow.references[0].revision, 2);
    assert_eq!(second.load_workspace().unwrap(), w);
    let w = apply(&mut s, &w, FlowChange::RemoveReference { reference_id });
    assert!(w.flow.references.is_empty());
    assert_eq!(s.load_workspace().unwrap(), w);
}

#[test]
fn failing_the_last_step_write_rolls_back_the_saved_action_and_the_outgoing_step() {
    let (dir, mut s, w) = fixture();
    let w = apply(&mut s, &w, add("A"));
    let request = input(&w, switch(&queue(&w)[0].id));
    let connection = Connection::open(dir.path().join("flow.sqlite3")).unwrap();
    connection
        .execute_batch(
            "CREATE TRIGGER fail_claim BEFORE UPDATE ON flow_steps
        WHEN NEW.current_action_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
        )
        .unwrap();
    let saved = s.export_bytes().unwrap();
    assert_eq!(
        s.change_flow(request.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(s.export_bytes().unwrap(), saved);
    assert_eq!(open(&dir).load_workspace().unwrap(), w);
    connection.execute_batch("DROP TRIGGER fail_claim").unwrap();
    let changed = s.change_flow(request.clone()).unwrap();
    assert_eq!(action(&changed).description, "A");
    assert_eq!(
        queue(&changed)[0].description.as_ref(),
        Some(&action(&w).description)
    );
    assert_eq!(s.change_flow(request).unwrap_err().code, "conflict");
    assert_eq!(s.load_workspace().unwrap(), changed);
}

#[test]
fn two_connections_cannot_both_switch_the_same_action() {
    let (dir, mut s, w) = fixture();
    let w = apply(&mut s, &w, add("A"));
    let w = apply(&mut s, &w, add("B"));
    let barrier = Arc::new(Barrier::new(2));
    let threads: Vec<_> = queue(&w)
        .into_iter()
        .map(|row| {
            let mut writer = open(&dir);
            let gate = barrier.clone();
            let request = input(&w, switch(&row.id));
            std::thread::spawn(move || {
                gate.wait();
                writer.change_flow(request)
            })
        })
        .collect();
    let results: Vec<_> = threads.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert_eq!(
        results.iter().find_map(|r| r.as_ref().err()).unwrap().code,
        "conflict"
    );
    let after = s.load_workspace().unwrap();
    assert_eq!(
        &after,
        results.iter().find_map(|r| r.as_ref().ok()).unwrap()
    );
    assert_eq!(after.flow.steps.len(), 3);
    assert_eq!(action(&after).revision, action(&w).revision + 1);
    assert_eq!(w.progress, after.progress);
}

#[test]
fn command_shapes_and_malformed_queue_graphs_are_rejected() {
    for change in [
        json!({"kind":"set_status","status":"ready","blocked_reason":null}),
        json!({"kind":"set_status","step_id":null,"status":"done"}),
        json!({"kind":"add_step","description":"A","stop_condition":"B","credit":4}),
        json!({"kind":"make_current","step_id":"a","objective_id":"b"}),
    ] {
        assert!(serde_json::from_value::<FlowChange>(change).is_err());
    }
    let (_dir, mut s, w) = fixture();
    let w = apply(&mut s, &w, add("A"));
    let w = apply(&mut s, &w, add("B"));
    let w = apply(&mut s, &w, switch(&queue(&w)[0].id));
    let saved = s.export_bytes().unwrap();
    let source: Value = serde_json::from_slice(&saved).unwrap();
    let queued = queue(&w);
    for (id, invalid) in [
        (&current(&w).id, json!({"position":0})),
        (
            &current(&w).id,
            json!({"description":"second current text"}),
        ),
        (
            &current(&w).id,
            json!({"current_action_id":w.actions[0].id}),
        ),
        (&queued[0].id, json!({"position":1})),
        (&queued[0].id, json!({"position":999})),
        (&queued[0].id, json!({"stop_condition":null})),
        (&queued[0].id, json!({"blocked_reason":"orphaned"})),
        (&queued[0].id, json!({"status":"blocked"})),
        (&queued[0].id, json!({"status":"accepted"})),
        (
            &queued[0].id,
            json!({"current_action_id":action(&w).id,"description":null,"stop_condition":null,"position":null}),
        ),
    ] {
        let mut bad = source.clone();
        let step = bad["flow"]["steps"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|r| r["id"] == id.as_str())
            .unwrap();
        step.as_object_mut()
            .unwrap()
            .extend(invalid.as_object().unwrap().clone());
        assert_eq!(
            s.preview_import(&serde_json::to_vec(&bad).unwrap(), "invalid.json".into())
                .unwrap_err()
                .code,
            "invalid_import"
        );
    }
    assert_eq!(s.export_bytes().unwrap(), saved);
    assert_eq!(s.load_workspace().unwrap(), w);
}
