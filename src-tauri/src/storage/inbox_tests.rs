use super::*;
use crate::inbox::CreateCaptureInput;
use crate::service::WorkspaceService;

fn capture(service: &mut WorkspaceService, text: &str) -> Workspace {
    service
        .create_capture(CreateCaptureInput {
            expected_generation: service.load_workspace().unwrap().generation,
            command_id: new_id(),
            text: text.into(),
        })
        .unwrap()
        .workspace
}

#[test]
fn legacy_envelopes_initialize_empty_and_cannot_erase_captures_at_preview_or_commit() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&path, &backups).unwrap();
    let modern = RecordSet::from(&service.load_workspace().unwrap());
    let mut old = modern.clone();
    old.flow = None;
    old.routines = None;
    old.identity = None;
    let mut envelopes = Vec::new();
    for version in (1..=5).rev() {
        old.schema_version = version;
        // Future fields cannot be smuggled into legacy payloads.
        assert!(parse_import(&encoded_records(&old).unwrap()).is_err());
        match version {
            5 => old.inbox = None,
            4 => old.daily = None,
            3 => old.world = None,
            2 => old.study = None,
            1 => old.progress = None,
            _ => unreachable!(),
        }
        let bytes = encoded_records(&old).unwrap();
        let (upgraded, source) = parse_import(&bytes).unwrap();
        assert_eq!(source, version);
        assert_eq!(upgraded, modern);
        let preview = service
            .preview_import(&bytes, "legacy.json".into())
            .unwrap();
        assert_eq!(preview.schema_version, version);
        assert_eq!(preview.incoming_counts.captures, 0);
        assert_eq!(preview.incoming_counts.capture_commands, 0);
        envelopes.push((bytes, upgraded, source));
    }
    let saved = capture(&mut service, "Synthetic item without a project");
    let mut repository = Repository::open(&path, &backups).unwrap();
    for (bytes, records, source) in envelopes {
        assert_eq!(
            service
                .preview_import(&bytes, "legacy.json".into())
                .unwrap_err()
                .code,
            "unsafe_legacy_import"
        );
        // Even a fresh generation cannot bypass the transaction's second check.
        assert_eq!(
            repository
                .restore(&saved.generation, records, &backups, source)
                .unwrap_err()
                .code,
            "unsafe_legacy_import"
        );
    }
    assert_eq!(repository.load().unwrap(), saved);
    let mut malformed = serde_json::to_value(modern).unwrap();
    malformed.as_object_mut().unwrap().remove("inbox");
    assert!(parse_import(&serde_json::to_vec(&malformed).unwrap()).is_err());
    malformed["inbox"] = serde_json::Value::Null;
    assert!(parse_import(&serde_json::to_vec(&malformed).unwrap()).is_err());
    malformed.as_object_mut().unwrap().remove("flow");
    malformed.as_object_mut().unwrap().remove("routines");
    malformed.as_object_mut().unwrap().remove("identity");
    malformed["schema_version"] = 5.into();
    assert!(parse_import(&serde_json::to_vec(&malformed).unwrap()).is_err());
}

#[test]
fn restore_failure_on_receipt_rolls_back_late_and_same_preview_can_retry() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&path, &backups).unwrap();
    let incoming = capture(&mut service, "First synthetic item");
    let bytes = service.export_bytes().unwrap();
    let saved = capture(&mut service, "Second synthetic item");
    let displaced = service.export_bytes().unwrap();
    let preview = service
        .preview_import(&bytes, "complete.json".into())
        .unwrap();
    assert_eq!(preview.current_counts.captures, 2);
    assert_eq!(preview.current_counts.capture_commands, 2);
    assert_eq!(preview.incoming_counts.captures, 1);
    assert_eq!(preview.incoming_counts.capture_commands, 1);
    let input = RestoreInput {
        token: preview.token,
        expected_generation: preview.generation,
    };
    let c = Connection::open(&path).unwrap();
    c.execute_batch("CREATE TRIGGER synthetic_fail BEFORE INSERT ON capture_commands BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;").unwrap();
    assert_eq!(
        service.restore_import(input.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(service.load_workspace().unwrap(), saved);
    assert!(
        fs::read_dir(&backups)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .any(|file| {
                file.extension().is_some_and(|ext| ext == "json")
                    && fs::read(file).unwrap() == displaced
            })
    );
    c.execute_batch("DROP TRIGGER synthetic_fail").unwrap();
    let restored = service.restore_import(input).unwrap();
    assert!(restored.backup_created);
    assert_ne!(restored.workspace.generation, incoming.generation);
    assert_eq!(restored.workspace.inbox, incoming.inbox);
    assert_eq!(service.export_bytes().unwrap(), bytes);
}

#[test]
fn failed_inbox_migration_rolls_back_ddl_and_preserves_old_data_and_version() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&path, &backups).unwrap();
    let w = service
        .create_project(CreateProjectInput {
            expected_generation: service.load_workspace().unwrap().generation,
            title: "Synthetic legacy project".into(),
        })
        .unwrap();
    drop(service);
    let c = Connection::open(&path).unwrap();
    c.execute_batch(
        "PRAGMA foreign_keys=OFF; DROP TABLE stewards; DROP TABLE routine_occurrences; DROP TABLE routine_definitions; DROP TABLE flow_steps; DROP TABLE flow_references; DROP INDEX flow_action_owner; DROP TABLE capture_commands; DROP TABLE captures; PRAGMA user_version=6;
                     CREATE TABLE capture_commands(synthetic TEXT);",
    )
    .unwrap();
    assert!(WorkspaceService::open(&path, &backups).is_err());
    assert_eq!(
        c.pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .unwrap(),
        6
    );
    assert_eq!(
        c.query_row(
            "SELECT count(*) FROM sqlite_master WHERE name='captures'",
            [],
            |row| row.get::<_, u32>(0)
        )
        .unwrap(),
        0
    );
    c.execute_batch("DROP TABLE capture_commands").unwrap();
    drop(c);
    let reopened = WorkspaceService::open(&path, &backups).unwrap();
    assert_eq!(reopened.load_workspace().unwrap(), w);
}
