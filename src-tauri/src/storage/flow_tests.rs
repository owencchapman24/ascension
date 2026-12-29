use super::*;
use crate::flow::{ChangeFlowInput, FlowChange};
use crate::inbox::CreateCaptureInput;
use crate::service::WorkspaceService;
use serde_json::json;

fn seed(service: &mut WorkspaceService) -> Workspace {
    let preview = service
        .preview_import(
            include_bytes!("../../../contracts/fixtures/sample-v1.json"),
            "synthetic.json".into(),
        )
        .unwrap();
    service
        .restore_import(RestoreInput {
            token: preview.token,
            expected_generation: preview.generation,
        })
        .unwrap()
        .workspace
}

fn change(service: &mut WorkspaceService, change: FlowChange) -> Workspace {
    let w = service.load_workspace().unwrap();
    service
        .change_flow(ChangeFlowInput {
            expected_generation: w.generation,
            objective_id: w.selected_objective_id.unwrap(),
            change,
        })
        .unwrap()
}

fn step() -> FlowChange {
    FlowChange::AddStep {
        description: "Check sample model measurements".into(),
        stop_condition: "There is one measurement for each part.".into(),
    }
}

fn reference() -> FlowChange {
    FlowChange::AddReference {
        label: "Sample model".into(),
        location: "Assembly guide, page 3".into(),
    }
}

#[test]
fn pre_flow_exports_upgrade_but_cannot_erase_steps_or_references_even_under_lock() {
    for change_kind in [step(), reference()] {
        let d = tempfile::tempdir().unwrap();
        let db = d.path().join("workspace.sqlite3");
        let backups = d.path().join("backups");
        let mut service = WorkspaceService::open(&db, &backups).unwrap();
        let modern = RecordSet::from(&service.load_workspace().unwrap());
        let mut old = modern.clone();
        old.routines = None;
        old.identity = None;
        let mut versions = Vec::new();
        for version in (1..=6).rev() {
            old.schema_version = version;
            match version {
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
            versions.push((bytes, source));
        }
        seed(&mut service);
        let saved = change(&mut service, change_kind);
        let mut repo = Repository::open(&db, &backups).unwrap();
        for (bytes, version) in versions {
            let err = service
                .preview_import(&bytes, "older.json".into())
                .unwrap_err();
            assert_eq!(err.code, "unsafe_legacy_import");
            assert!(err.message.contains("Project Flow"));
            // Directly exercise the locked replacement with a valid generation.
            assert_eq!(
                repo.restore(&saved.generation, modern.clone(), &backups, version)
                    .unwrap_err()
                    .code,
                "unsafe_legacy_import"
            );
        }
        assert_eq!(repo.load().unwrap(), saved);
    }
}

#[test]
fn flow_envelope_and_record_identities_are_strict_before_replacement() {
    let d = tempfile::tempdir().unwrap();
    let mut service =
        WorkspaceService::open(&d.path().join("db"), &d.path().join("backups")).unwrap();
    let seed = seed(&mut service);
    service
        .create_capture(CreateCaptureInput {
            expected_generation: seed.generation,
            command_id: new_id(),
            text: "Check the sample layout".into(),
        })
        .unwrap();
    change(&mut service, step());
    let saved = change(&mut service, reference());
    let original = serde_json::to_value(RecordSet::from(&saved)).unwrap();
    let mut bad = original.clone();
    bad.as_object_mut().unwrap().remove("flow");
    let mut malformed = vec![bad];
    for version in [6, 7, 8, 9] {
        for value in [
            json!(null),
            json!({"steps":[]}),
            json!({"references":[]}),
            json!({"steps":[],"references":[],"extra":true}),
        ] {
            let mut bad = original.clone();
            bad["schema_version"] = json!(version);
            if version < 9 {
                bad.as_object_mut().unwrap().remove("identity");
            }
            if version < 8 {
                bad.as_object_mut().unwrap().remove("routines");
            }
            bad["flow"] = value;
            malformed.push(bad);
        }
    }
    let mut legacy = original.clone();
    legacy["schema_version"] = json!(6);
    legacy.as_object_mut().unwrap().remove("routines");
    legacy.as_object_mut().unwrap().remove("identity");
    malformed.push(legacy);
    for key in ["steps", "references"] {
        for (field, value) in [
            ("id", json!(saved.actions[0].id)),
            ("id", json!(saved.inbox.commands[0].id)),
            ("id", json!(saved.progress.slots[0].id)),
            ("revision", json!(0)),
            ("created_at", json!("not a timestamp")),
            ("updated_at", json!("2026-02-30T12:00:00.000Z")),
        ] {
            let mut bad = original.clone();
            bad["flow"][key][0][field] = value;
            malformed.push(bad);
        }
    }
    let mut same_id = original;
    same_id["flow"]["references"][0]["id"] = json!(saved.flow.steps[0].id);
    malformed.push(same_id);
    for bad in malformed {
        let err = service
            .preview_import(&serde_json::to_vec(&bad).unwrap(), "malformed.json".into())
            .unwrap_err();
        assert_eq!(err.code, "invalid_import");
    }
    assert_eq!(service.load_workspace().unwrap(), saved);
}

#[test]
fn late_flow_restore_failure_rolls_back_the_current_action_and_retries_with_full_backup() {
    let d = tempfile::tempdir().unwrap();
    let db = d.path().join("workspace.sqlite3");
    let backups = d.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    seed(&mut service);
    change(&mut service, step());
    let incoming = change(&mut service, reference());
    let bytes = service.export_bytes().unwrap();
    let saved = change(
        &mut service,
        FlowChange::MakeCurrent {
            step_id: incoming.flow.steps[0].id.clone(),
        },
    );
    assert_eq!(saved.actions.len(), incoming.actions.len());
    assert_ne!(saved.actions, incoming.actions);
    let displaced = service.export_bytes().unwrap();
    let preview = service
        .preview_import(&bytes, "complete.json".into())
        .unwrap();
    assert_eq!(preview.schema_version, 9);
    assert_eq!(preview.current_counts.flow_steps, 2);
    assert_eq!(preview.incoming_counts.flow_steps, 1);
    assert_eq!(preview.incoming_counts.flow_references, 1);
    let input = RestoreInput {
        token: preview.token,
        expected_generation: preview.generation,
    };
    let c = Connection::open(&db).unwrap();
    c.execute_batch("CREATE TRIGGER fail_reference BEFORE INSERT ON flow_references BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;").unwrap();
    assert_eq!(
        service.restore_import(input.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(service.load_workspace().unwrap(), saved);
    assert!(fs::read_dir(&backups).unwrap().any(|entry| {
        let file = entry.unwrap().path();
        file.extension().is_some_and(|ext| ext == "json") && fs::read(file).unwrap() == displaced
    }));
    c.execute_batch("DROP TRIGGER fail_reference").unwrap();
    assert!(service.restore_import(input).unwrap().backup_created);
    assert_eq!(service.export_bytes().unwrap(), bytes);
    drop(service);
    let reopened = WorkspaceService::open(&db, &backups).unwrap();
    assert_eq!(reopened.export_bytes().unwrap(), bytes);
}

#[test]
fn failed_flow_ddl_preserves_database_version_and_existing_action_then_can_retry() {
    let d = tempfile::tempdir().unwrap();
    let db = d.path().join("workspace.sqlite3");
    let backups = d.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let saved = seed(&mut service);
    drop(service);
    let c = Connection::open(&db).unwrap();
    c.execute_batch(
        "DROP TABLE stewards; DROP TABLE routine_occurrences; DROP TABLE routine_definitions; DROP TABLE flow_steps; DROP TABLE flow_references; DROP INDEX flow_action_owner;
        PRAGMA user_version=7; CREATE TABLE flow_references(synthetic TEXT);",
    )
    .unwrap();
    assert!(WorkspaceService::open(&db, &backups).is_err());
    assert_eq!(
        c.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
            .unwrap(),
        7
    );
    assert_eq!(
        c.query_row(
            "SELECT count(*) FROM sqlite_master WHERE name IN ('flow_action_owner','flow_steps')",
            [],
            |r| r.get::<_, u32>(0)
        )
        .unwrap(),
        0
    );
    c.execute_batch("DROP TABLE flow_references").unwrap();
    let migrated = WorkspaceService::open(&db, &backups).unwrap();
    assert_eq!(migrated.load_workspace().unwrap(), saved);
    assert_eq!(
        c.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
            .unwrap(),
        10
    );
}
