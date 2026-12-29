//! Routines at the public service boundary, backed by real SQLite.
use ascension_lib::{domain::*, routines::*, service::WorkspaceService};
use chrono::{Datelike, Days, Local};
use serde_json::{Value, json};
use std::sync::{Arc, Barrier};
use tempfile::TempDir;
use uuid::Uuid;

fn open(dir: &TempDir) -> WorkspaceService {
    WorkspaceService::open(
        &dir.path().join("workspace.sqlite3"),
        &dir.path().join("backups"),
    )
    .unwrap()
}
fn input(w: &Workspace, change: RoutineChange) -> ChangeRoutineInput {
    ChangeRoutineInput {
        expected_generation: w.generation.clone(),
        expected_date: Local::now().date_naive().to_string(),
        change,
    }
}
fn add(w: &Workspace) -> ChangeRoutineInput {
    input(
        w,
        RoutineChange::Create {
            title: "Draw a sample".into(),
            schedule: RoutineSchedule::Weekly { target: 3 },
        },
    )
}
fn record(w: &Workspace, slot: u8, status: OccurrenceStatus) -> ChangeRoutineInput {
    let today = Local::now().date_naive();
    let week = today - Days::new(today.weekday().num_days_from_monday().into());
    input(
        w,
        RoutineChange::Record {
            routine_id: w.routines.definitions[0].id.clone(),
            period_start: week.to_string(),
            slot,
            status,
        },
    )
}
fn restore(s: &mut WorkspaceService, bytes: &[u8]) -> Workspace {
    let p = s.preview_import(bytes, "synthetic.json".into()).unwrap();
    s.restore_import(RestoreInput {
        token: p.token,
        expected_generation: p.generation,
    })
    .unwrap()
    .workspace
}

#[test]
fn stale_days_double_submits_and_competing_sessions_do_not_inflate_progress() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir);
    let w = s.load_workspace().unwrap();
    let request = add(&w);
    let mut old = request.clone();
    old.expected_date = "2001-01-01".into();
    assert_eq!(s.change_routine(old).unwrap_err().code, "conflict");
    assert_eq!(s.load_workspace().unwrap(), w);
    let w = s.change_routine(request.clone()).unwrap();
    assert_eq!(s.change_routine(request).unwrap_err().code, "conflict");
    let gate = Arc::new(Barrier::new(2));
    let handles: Vec<_> = (0..2)
        .map(|_| {
            let mut writer = open(&dir);
            let gate = Arc::clone(&gate);
            let request = record(&w, 1, OccurrenceStatus::Done);
            std::thread::spawn(move || {
                gate.wait();
                writer.change_routine(request)
            })
        })
        .collect();
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert_eq!(
        results.iter().find_map(|r| r.as_ref().err()).unwrap().code,
        "conflict"
    );
    let current = s.load_workspace().unwrap();
    assert_eq!(current.routines.occurrences.len(), 1);
    assert_eq!(current.routines.definitions.len(), 1);
    assert!(
        s.change_routine(record(&current, 1, OccurrenceStatus::Done))
            .is_err()
    );
    drop(s);
    let mut reopened = open(&dir);
    assert_eq!(
        reopened
            .change_routine(record(&w, 1, OccurrenceStatus::Done))
            .unwrap_err()
            .code,
        "conflict"
    );
    assert_eq!(reopened.load_workspace().unwrap(), current);
}

#[test]
fn undo_relog_and_complete_restore_keep_identity_and_only_affect_routines() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir);
    let base = restore(
        &mut s,
        include_bytes!("../../contracts/fixtures/sample-v1.json"),
    );
    let created = s.change_routine(add(&base)).unwrap();
    let logged = s
        .change_routine(record(&created, 1, OccurrenceStatus::Done))
        .unwrap();
    let undone = s
        .change_routine(record(&logged, 1, OccurrenceStatus::Open))
        .unwrap();
    let mut expected = RecordSet::from(&base);
    expected.routines = Some(undone.routines.clone());
    assert_eq!(RecordSet::from(&undone), expected);
    let bytes = s.export_bytes().unwrap();
    let other = tempfile::tempdir().unwrap();
    let mut target = open(&other);
    let preview = target.preview_import(&bytes, "sample.json".into()).unwrap();
    assert_eq!(preview.schema_version, 8);
    assert_eq!(preview.incoming_counts.routine_definitions, 1);
    assert_eq!(preview.incoming_counts.routine_occurrences, 1);
    let recovered = restore(&mut target, &bytes);
    assert_eq!(target.export_bytes().unwrap(), bytes);
    let saved = target
        .change_routine(record(&recovered, 1, OccurrenceStatus::Done))
        .unwrap();
    let row = &saved.routines.occurrences[0];
    assert_eq!(row.id, logged.routines.occurrences[0].id);
    assert_eq!(row.revision, 3);
    expected.routines = Some(saved.routines.clone());
    assert_eq!(RecordSet::from(&saved), expected);
    drop(target);
    assert_eq!(open(&other).load_workspace().unwrap(), saved);
}

#[test]
fn forged_periods_slots_counts_and_schedule_snapshots_cannot_replace_saved_work() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir);
    let created = s.change_routine(add(&s.load_workspace().unwrap())).unwrap();
    let logged = s
        .change_routine(record(&created, 1, OccurrenceStatus::Done))
        .unwrap();
    let saved = s
        .change_routine(record(&logged, 2, OccurrenceStatus::Done))
        .unwrap();
    let bytes = s.export_bytes().unwrap();
    let mut valid: Value = serde_json::from_slice(&bytes).unwrap();
    let rows = valid["routines"]["occurrences"].as_array_mut().unwrap();
    rows.sort_by_key(|v| v["slot"].as_u64());
    for (index, field, value) in [
        (0, "id", json!(saved.routines.definitions[0].id)),
        (0, "routine_id", json!(Uuid::new_v4())),
        (0, "status", json!("skipped")),
        (0, "status", json!("open")),
        (1, "slot", json!(1)),
        (1, "slot", json!(3)),
        (1, "recorded_on", json!("0000-01-01")),
        (1, "period_start", json!("2001-01-02")),
        (0, "schedule", json!({"kind":"weekly","target":4})),
        (1, "schedule", json!({"kind":"weekly","target":1})),
        (
            1,
            "schedule",
            json!({"kind":"scheduled","weekdays":[1],"keep_open":true}),
        ),
        (1, "reward", json!(4)),
    ] {
        let mut bad = valid.clone();
        bad["routines"]["occurrences"][index][field] = value;
        assert!(
            s.preview_import(&serde_json::to_vec(&bad).unwrap(), "changed.json".into())
                .is_err(),
            "{field}"
        );
    }
    assert_eq!(s.export_bytes().unwrap(), bytes);
    assert_eq!(s.load_workspace().unwrap(), saved);
}
