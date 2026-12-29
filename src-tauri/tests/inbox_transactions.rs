//! Exercise native command boundaries against real, disposable SQLite files.
use ascension_lib::{domain::*, inbox::*, service::WorkspaceService};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::sync::{Arc, Barrier};
use uuid::Uuid;

fn id() -> String {
    Uuid::new_v4().to_string()
}
fn open(dir: &tempfile::TempDir) -> WorkspaceService {
    WorkspaceService::open(
        &dir.path().join("work.sqlite3"),
        &dir.path().join("backups"),
    )
    .unwrap()
}
fn create_input(service: &WorkspaceService) -> CreateCaptureInput {
    CreateCaptureInput {
        expected_generation: service.load_workspace().unwrap().generation,
        command_id: id(),
        text: "Review sample 42".into(),
    }
}
fn prepare(s: &mut WorkspaceService) -> PromoteCaptureInput {
    let w = s
        .create_project(CreateProjectInput {
            expected_generation: s.load_workspace().unwrap().generation,
            title: "Synthetic workshop".into(),
        })
        .unwrap();
    let result = s.create_capture(create_input(s)).unwrap();
    PromoteCaptureInput {
        expected_generation: result.workspace.generation,
        command_id: id(),
        capture_id: result.capture.id,
        project_id: w.projects[0].id.clone(),
        title: "Synthetic review".into(),
        criterion: "The checklist has a result.".into(),
    }
}

#[test]
fn validation_rejects_forged_authority_and_invalid_input_without_changes() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir);
    let request = create_input(&s);
    for text in [
        " ".into(),
        "bad\0data".into(),
        "two\nlines".into(),
        "\u{2028}break".into(),
        "🙂".repeat(1001),
    ] {
        assert_eq!(
            s.create_capture(CreateCaptureInput {
                text,
                ..request.clone()
            })
            .unwrap_err()
            .code,
            "invalid_input"
        );
    }
    let mut forged = json!({"expected_generation":request.expected_generation,"command_id":request.command_id,"text":"Sample","reward":4});
    assert!(serde_json::from_value::<CreateCaptureInput>(forged.clone()).is_err());
    forged.as_object_mut().unwrap().remove("reward");
    assert!(serde_json::from_value::<CreateCaptureInput>(forged).is_ok());
    for change in [
        json!({"kind":"link"}),
        json!({"kind":"complete","completed":true,"issued_bc":4}),
        json!({"kind":"promote"}),
        json!({"kind":"erase"}),
    ] {
        assert!(serde_json::from_value::<CaptureChange>(change).is_err());
    }
    let saved = s
        .create_capture(CreateCaptureInput {
            text: "🙂".repeat(1000),
            ..request
        })
        .unwrap();
    assert_eq!(saved.workspace.inbox.captures.len(), 1);
    let promotion = prepare(&mut s);
    let before = s.export_bytes().unwrap();
    for i in [
        PromoteCaptureInput {
            capture_id: id(),
            ..promotion.clone()
        },
        PromoteCaptureInput {
            project_id: id(),
            ..promotion.clone()
        },
        PromoteCaptureInput {
            title: " ".into(),
            ..promotion.clone()
        },
        PromoteCaptureInput {
            criterion: "".into(),
            ..promotion.clone()
        },
        PromoteCaptureInput {
            title: "T".repeat(501),
            ..promotion.clone()
        },
        PromoteCaptureInput {
            criterion: "C".repeat(2001),
            ..promotion.clone()
        },
        PromoteCaptureInput {
            expected_generation: id(),
            ..promotion.clone()
        },
    ] {
        assert!(s.promote_capture(i).is_err());
    }
    assert_eq!(s.export_bytes().unwrap(), before);
}

#[test]
fn failed_receipt_insert_rolls_back_the_entire_create_or_promotion_then_retries() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir);
    let sql = Connection::open(dir.path().join("work.sqlite3")).unwrap();
    let fail = "CREATE TRIGGER abort_receipt BEFORE INSERT ON capture_commands BEGIN SELECT RAISE(ABORT,'simulated failure'); END;";
    let retry = "DROP TRIGGER abort_receipt";
    let create = create_input(&s);
    let initial = s.load_workspace().unwrap();
    sql.execute_batch(fail).unwrap();
    assert_eq!(
        s.create_capture(create.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(s.load_workspace().unwrap(), initial);
    sql.execute_batch(retry).unwrap();
    s.create_capture(create).unwrap();
    let promotion = prepare(&mut s);
    let before = s.load_workspace().unwrap();
    sql.execute_batch(fail).unwrap();
    assert_eq!(
        s.promote_capture(promotion.clone()).unwrap_err().code,
        "storage_error"
    );
    drop(s);
    let mut s = open(&dir);
    assert_eq!(s.load_workspace().unwrap(), before);
    sql.execute_batch(retry).unwrap();
    let saved = s.promote_capture(promotion).unwrap();
    assert_eq!(saved.workspace.objectives.len(), 1);
    assert_eq!(saved.workspace.progress.slots.len(), 1);
    assert!(saved.workspace.selected_objective_id.is_none());
}

#[test]
fn independent_writers_serialize_retries_and_cannot_double_promote() {
    let dir = tempfile::tempdir().unwrap();
    let mut one = open(&dir);
    let mut two = open(&dir);
    let w = one
        .create_project(CreateProjectInput {
            expected_generation: one.load_workspace().unwrap().generation,
            title: "Synthetic project".into(),
        })
        .unwrap();
    let create = create_input(&one);
    let barrier = Arc::new(Barrier::new(2));
    let run = |s: &mut WorkspaceService| {
        barrier.wait();
        let saved = s.create_capture(create.clone());
        // Keep both writers here so even the last create replay sees the same generation.
        barrier.wait();
        let saved = saved.unwrap();
        let result = s.promote_capture(PromoteCaptureInput {
            command_id: id(),
            capture_id: saved.capture.id.clone(),
            project_id: w.projects[0].id.clone(),
            title: "One goal".into(),
            criterion: "A sample exists.".into(),
            expected_generation: saved.workspace.generation.clone(),
        });
        (saved.capture.id, result)
    };
    let (left, right) = std::thread::scope(|scope| {
        let join = scope.spawn(|| run(&mut one));
        let right = run(&mut two);
        (join.join().unwrap(), right)
    });
    assert_eq!(left.0, right.0);
    let error = match (left.1, right.1) {
        (Ok(_), Err(e)) | (Err(e), Ok(_)) => e,
        _ => panic!("Exactly one promotion must commit"),
    };
    assert_eq!(error.code, "conflict");
    let w = one.load_workspace().unwrap();
    assert_eq!(w, two.load_workspace().unwrap());
    assert_eq!(
        (
            w.inbox.captures.len(),
            w.inbox.commands.len(),
            w.objectives.len(),
            w.progress.slots.len()
        ),
        (1, 2, 1, 1)
    );
}

#[test]
fn simultaneous_identical_promotions_return_the_same_destination() {
    let dir = tempfile::tempdir().unwrap();
    let mut one = open(&dir);
    let promotion = prepare(&mut one);
    let mut two = open(&dir);
    let start = Barrier::new(2);
    let run = |s: &mut WorkspaceService| {
        start.wait();
        s.promote_capture(promotion.clone()).unwrap()
    };
    let (first, second) = std::thread::scope(|scope| {
        let writer = scope.spawn(|| run(&mut one));
        let concurrent = run(&mut two);
        (writer.join().unwrap(), concurrent)
    });
    assert_eq!(first.capture, second.capture);
    assert_eq!(first.workspace, second.workspace);
    assert_eq!(first.workspace.inbox.commands.len(), 2);
    assert_eq!(first.workspace.objectives.len(), 1);
    assert_eq!(first.workspace.progress.slots.len(), 1);
}

#[test]
fn rejected_receipts_and_invalid_references_never_replace_good_history() {
    let dir = tempfile::tempdir().unwrap();
    let mut s = open(&dir);
    let promotion = prepare(&mut s);
    s.promote_capture(promotion).unwrap();
    let bytes = s.export_bytes().unwrap();
    let valid: Value = serde_json::from_slice(&bytes).unwrap();
    let mut cases = Vec::new();
    for (field, value) in [
        ("original_text", json!("Altered")),
        ("revision", json!(1)),
        ("archived", json!(0)),
        ("linked_objective_id", json!(id())),
        ("promoted_objective_id", json!(id())),
        ("promotion_command_id", Value::Null),
        ("create_command_id", json!(id())),
        ("updated_at", json!("yesterday")),
        ("id", valid["projects"][0]["id"].clone()),
        ("accepted", json!(true)),
    ] {
        let mut v = valid.clone();
        v["inbox"]["captures"][0][field] = value;
        cases.push(v);
    }
    for field in ["commands", "captures"] {
        let mut v = valid.clone();
        v["inbox"][field] = json!([]);
        cases.push(v);
        let mut v = valid.clone();
        let rows = v["inbox"][field].as_array_mut().unwrap();
        rows.push(rows[0].clone());
        cases.push(v);
    }
    for idx in 0..2 {
        let mut v = valid.clone();
        v["inbox"]["commands"][idx]["expected_generation"] = json!(id());
        cases.push(v);
        let mut v = valid.clone();
        v["inbox"]["commands"][idx]["capture_id"] = json!(id());
        cases.push(v);
    }
    for v in cases {
        assert!(
            s.preview_import(&serde_json::to_vec(&v).unwrap(), "malformed.json".into())
                .is_err()
        );
    }
    assert_eq!(s.export_bytes().unwrap(), bytes);
}
