use super::*;
use crate::routines::{OccurrenceStatus, RoutineChange, RoutineSchedule};
use crate::service::WorkspaceService;
use serde_json::json;

fn create(w: &mut Workspace) -> Result<bool, CommandError> {
    routines::change(
        &mut w.routines,
        RoutineChange::Create {
            title: "Review the sample plan".into(),
            schedule: RoutineSchedule::Weekly { target: 3 },
        },
        "2026-10-05".parse().unwrap(),
        "2026-10-05T12:00:00.000Z",
    )
}

fn record(w: &mut Workspace) -> Result<bool, CommandError> {
    let routine_id = w.routines.definitions[0].id.clone();
    routines::change(
        &mut w.routines,
        RoutineChange::Record {
            routine_id,
            period_start: "2026-10-05".into(),
            slot: 1,
            status: OccurrenceStatus::Done,
        },
        "2026-10-06".parse().unwrap(),
        "2026-10-06T12:00:00.000Z",
    )
}

#[test]
fn no_legacy_export_can_erase_even_an_unused_routine_at_preview_or_commit() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let mut repo = Repository::open(&db, &backups).unwrap();
    let initial = repo.load().unwrap();
    let modern = RecordSet::from(&initial);
    let mut old = modern.clone();
    old.identity = None;
    let saved = repo.change(&initial.generation, create).unwrap();
    for version in (1..=7).rev() {
        old.schema_version = version;
        match version {
            7 => old.routines = None,
            6 => old.flow = None,
            5 => old.inbox = None,
            4 => old.daily = None,
            3 => old.world = None,
            2 => old.study = None,
            1 => old.progress = None,
            _ => unreachable!(),
        }
        let bytes = encoded_records(&old).unwrap();
        let (upgraded, source) = parse_import(&bytes).unwrap();
        assert_eq!(upgraded, modern);
        assert_eq!(source, version);
        let error = service
            .preview_import(&bytes, "older.json".into())
            .unwrap_err();
        assert_eq!(error.code, "unsafe_legacy_import");
        assert!(error.message.contains("routines"));
        assert_eq!(
            repo.restore(&saved.generation, upgraded, &backups, source)
                .unwrap_err()
                .code,
            "unsafe_legacy_import"
        );
    }
    assert_eq!(repo.load().unwrap(), saved);
}

#[test]
fn routine_envelope_metadata_and_ids_are_strict_across_collections() {
    let dir = tempfile::tempdir().unwrap();
    let mut repo = Repository::open(&dir.path().join("db"), &dir.path().join("backups")).unwrap();
    let initial = repo.load().unwrap();
    let mut records = RecordSet::from(&initial);
    records.identity = None;
    records.schema_version = 7;
    assert!(parse_import(&encoded_records(&records).unwrap()).is_err());
    records.schema_version = 8;
    records.routines = None;
    assert!(parse_import(&encoded_records(&records).unwrap()).is_err());
    let first = repo.change(&initial.generation, create).unwrap();
    let saved = repo.change(&first.generation, record).unwrap();
    let original = serde_json::to_value(RecordSet::from(&saved)).unwrap();
    for value in [
        json!(null),
        json!({"definitions":[]}),
        json!({"occurrences":[]}),
        json!({"definitions":[],"occurrences":[],"reward":4}),
    ] {
        for version in [7, 8, 9] {
            let mut bad = original.clone();
            bad["schema_version"] = json!(version);
            if version < 9 {
                bad.as_object_mut().unwrap().remove("identity");
            }
            bad["routines"] = value.clone();
            assert!(parse_import(&serde_json::to_vec(&bad).unwrap()).is_err());
        }
    }
    for key in ["definitions", "occurrences"] {
        for (field, value) in [
            ("revision", json!(0)),
            ("id", json!("invalid UUID")),
            ("created_at", json!("2026-02-30T12:00:00.000Z")),
            ("updated_at", json!("yesterday")),
        ] {
            let mut bad = original.clone();
            bad["routines"][key][0][field] = value;
            assert!(parse_import(&serde_json::to_vec(&bad).unwrap()).is_err());
        }
        let mut collision = original.clone();
        collision["projects"] = json!([{
            "id": original["routines"][key][0]["id"], "revision": 1, "title":"Synthetic",
            "created_at":"2026-10-05T10:00:00.000Z", "updated_at":"2026-10-05T10:00:00.000Z"
        }]);
        let err = parse_import(&serde_json::to_vec(&collision).unwrap()).unwrap_err();
        assert!(err.message.contains("unique"));
    }
}

#[test]
fn failed_routine_migration_preserves_v8_and_retries_without_rewriting_existing_records() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let saved = service
        .create_project(CreateProjectInput {
            expected_generation: service.load_workspace().unwrap().generation,
            title: "Synthetic preservation test".into(),
        })
        .unwrap();
    drop(service);
    let c = Connection::open(&db).unwrap();
    c.execute_batch(
        "DROP TABLE stewards; DROP TABLE routine_occurrences; DROP TABLE routine_definitions;
         PRAGMA user_version=8; CREATE TABLE routine_occurrences(synthetic TEXT);",
    )
    .unwrap();
    assert!(WorkspaceService::open(&db, &backups).is_err());
    assert_eq!(
        c.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
            .unwrap(),
        8
    );
    assert_eq!(
        c.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE name='routine_definitions'",
            [],
            |r| r.get::<_, u32>(0)
        )
        .unwrap(),
        0
    );
    assert_eq!(read_workspace_rows(&c, 8).unwrap(), saved);
    c.execute_batch("DROP TABLE routine_occurrences").unwrap();
    let reopened = WorkspaceService::open(&db, &backups).unwrap();
    assert_eq!(reopened.load_workspace().unwrap(), saved);
    assert_eq!(
        c.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
            .unwrap(),
        10
    );
}

#[test]
fn occurrence_writes_are_targeted_and_generation_failure_rolls_back_the_slot() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let mut repo = Repository::open(&db, &dir.path().join("backups")).unwrap();
    let initial = repo.load().unwrap();
    let saved = repo.change(&initial.generation, create).unwrap();
    let c = Connection::open(&db).unwrap();
    c.execute_batch(
        "CREATE TRIGGER forbid_rewrite BEFORE UPDATE ON routine_definitions BEGIN SELECT RAISE(ABORT,'unrelated update'); END;
         CREATE TRIGGER forbid_delete BEFORE DELETE ON routine_definitions BEGIN SELECT RAISE(ABORT,'unrelated delete'); END;
         CREATE TRIGGER fail_commit BEFORE UPDATE ON workspace_state BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
    ).unwrap();
    assert_eq!(
        repo.change(&saved.generation, record).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(repo.load().unwrap(), saved);
    c.execute_batch("DROP TRIGGER fail_commit").unwrap();
    let done = repo.change(&saved.generation, record).unwrap();
    let occurrence = &done.routines.occurrences[0];
    let mut duplicate = occurrence.clone();
    duplicate.id = new_id();
    assert!(json::insert(&c, "routine_occurrences", &duplicate.id, &duplicate).is_err());
    let mut moved = occurrence.clone();
    moved.revision += 1;
    moved.slot = 2;
    assert!(json::update(&c, "routine_occurrences", &moved.id, &moved).is_err());
    assert_eq!(repo.load().unwrap(), done);
}

#[test]
fn late_occurrence_failure_rolls_back_replacement_and_the_same_preview_can_retry() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let mut repo = Repository::open(&db, &backups).unwrap();
    let initial = repo.load().unwrap();
    let saved = repo.change(&initial.generation, create).unwrap();
    let with_history = repo.change(&saved.generation, record).unwrap();
    let bytes = service.export_bytes().unwrap();
    let before = repo.change(&with_history.generation, create).unwrap();
    let displaced = service.export_bytes().unwrap();
    let preview = service
        .preview_import(&bytes, "complete.json".into())
        .unwrap();
    assert_eq!(preview.schema_version, 9);
    assert_eq!(preview.current_counts.routine_definitions, 2);
    assert_eq!(preview.incoming_counts.routine_definitions, 1);
    assert_eq!(preview.incoming_counts.routine_occurrences, 1);
    let input = RestoreInput {
        token: preview.token,
        expected_generation: preview.generation,
    };
    let c = Connection::open(&db).unwrap();
    c.execute_batch("CREATE TRIGGER fail_occurrence BEFORE INSERT ON routine_occurrences BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").unwrap();
    assert_eq!(
        service.restore_import(input.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(service.load_workspace().unwrap(), before);
    assert!(fs::read_dir(&backups).unwrap().any(|entry| {
        let file = entry.unwrap().path();
        file.extension().is_some_and(|ext| ext == "json") && fs::read(file).unwrap() == displaced
    }));
    c.execute_batch("DROP TRIGGER fail_occurrence").unwrap();
    assert!(service.restore_import(input).unwrap().backup_created);
    assert_eq!(service.export_bytes().unwrap(), bytes);
}

#[test]
fn both_routine_collections_count_toward_the_workspace_limit() {
    let (empty, _) =
        parse_import(include_bytes!("../../../contracts/fixtures/empty-v1.json")).unwrap();
    let mut w = empty.into_workspace(new_id());
    create(&mut w).unwrap();
    record(&mut w).unwrap();
    let mut full = RecordSet::from(&w);
    let time = now();
    full.projects = (0..MAX_RECORDS - 2)
        .map(|_| Project {
            id: new_id(),
            title: "Synthetic".into(),
            revision: 1,
            created_at: time.clone(),
            updated_at: time.clone(),
        })
        .collect();
    validate_records(&full).unwrap();
    full.projects.push(Project {
        id: new_id(),
        ..full.projects[0].clone()
    });
    assert!(
        validate_records(&full)
            .unwrap_err()
            .message
            .contains("12,500")
    );
}
