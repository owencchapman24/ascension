use super::*;
use crate::identity::{Crest, Emblem, Palette, SaveStewardInput};
use crate::service::WorkspaceService;
use serde_json::json;

fn input(w: &Workspace) -> SaveStewardInput {
    SaveStewardInput {
        expected_generation: w.generation.clone(),
        name: "Rowan".into(),
        title: "Surveyor".into(),
        emblem: Emblem::Heron,
        crest: Crest::Beacon,
        palette: Palette::Tide,
    }
}

#[test]
fn steward_is_optional_before_chapter_entry_and_updates_are_targeted_and_generation_checked() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let mut other = WorkspaceService::open(&db, &backups).unwrap();
    let empty = service.load_workspace().unwrap();
    assert!(empty.identity.steward.is_none());
    let initial = service.save_steward(input(&empty)).unwrap();
    let first = initial.identity.steward.as_ref().unwrap();
    assert_eq!(first.revision, 1);
    assert_eq!(first.created_at, first.updated_at);
    assert_ne!(empty.generation, initial.generation);
    assert_eq!(
        other.save_steward(input(&empty)).unwrap_err().code,
        "conflict"
    );
    assert_eq!(other.save_steward(input(&initial)).unwrap(), initial);

    let c = Connection::open(&db).unwrap();
    let mut second = first.clone();
    second.id = new_id();
    assert!(json::insert(&c, "stewards", &second.id, &second).is_err());
    assert!(json::update(&c, "stewards", &first.id, first).is_err());
    c.execute_batch(
        "CREATE TRIGGER no_delete BEFORE DELETE ON stewards BEGIN SELECT RAISE(ABORT,'unexpected delete'); END;
         CREATE TRIGGER no_insert BEFORE INSERT ON stewards BEGIN SELECT RAISE(ABORT,'unexpected insert'); END;
         CREATE TRIGGER fail_generation BEFORE UPDATE ON workspace_state BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
    ).unwrap();
    let edit = SaveStewardInput {
        name: "🌿".repeat(48),
        title: String::new(),
        emblem: Emblem::Fox,
        crest: Crest::Star,
        palette: Palette::Pine,
        ..input(&initial)
    };
    assert_eq!(
        service.save_steward(edit.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(other.load_workspace().unwrap(), initial);
    c.execute_batch("DROP TRIGGER fail_generation").unwrap();
    let revised = service.save_steward(edit.clone()).unwrap();
    let row = revised.identity.steward.as_ref().unwrap();
    assert_eq!(row.id, first.id);
    assert_eq!(row.created_at, first.created_at);
    assert_eq!(row.revision, 2);
    assert_eq!(row.name, edit.name);
    assert_eq!(row.title, "");
    assert_eq!(
        (row.crest, row.emblem, row.palette),
        (Crest::Star, Emblem::Fox, Palette::Pine)
    );
    let mut expected = empty;
    expected.identity = revised.identity.clone();
    expected.generation = revised.generation.clone();
    assert_eq!(revised, expected);
    drop((c, service, other));
    let reopened = WorkspaceService::open(&db, &backups).unwrap();
    assert_eq!(reopened.load_workspace().unwrap(), expected);
}

#[test]
fn corrupt_steward_and_malformed_appearance_records_cannot_enter_saved_state() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let w = service
        .create_project(CreateProjectInput {
            expected_generation: service.load_workspace().unwrap().generation,
            title: "Illustrate a sample guide".into(),
        })
        .unwrap();
    let w = service.save_steward(input(&w)).unwrap();
    let before = serde_json::to_value(RecordSet::from(&w)).unwrap();
    for bad in [
        "x".repeat(49),
        "\n".into(),
        "\t".into(),
        "a\0b".into(),
        "\u{2028}".into(),
        "\u{2029}".into(),
        "\u{85}".into(),
    ] {
        let mut invalid = input(&w);
        invalid.name.clone_from(&bad);
        assert_eq!(
            service.save_steward(invalid).unwrap_err().code,
            "invalid_input"
        );
        let mut invalid = before.clone();
        invalid["identity"]["steward"]["title"] = json!(bad);
        assert!(parse_import(&serde_json::to_vec(&invalid).unwrap()).is_err());
    }
    for (key, value) in [
        ("id", json!(w.projects[0].id)),
        ("revision", json!(0)),
        ("updated_at", json!("invalid")),
        ("emblem", json!({"fox":null})),
        ("crest", json!("unknown")),
        ("palette", json!(null)),
        ("reward", json!(4)),
        ("name", json!(47)),
    ] {
        let mut invalid = before.clone();
        invalid["identity"]["steward"][key] = value;
        assert!(
            service
                .preview_import(
                    &serde_json::to_vec(&invalid).unwrap(),
                    "invalid.json".into()
                )
                .is_err()
        );
    }
    let mut command = json!({
        "expected_generation": w.generation, "name": "", "title": "",
        "emblem": "owl", "crest": "bridge", "palette": "clay"
    });
    type Request = crate::identity::Object<SaveStewardInput>;
    assert!(serde_json::from_value::<Request>(command.clone()).is_ok());
    let positional = json!([w.generation, "", "", "owl", "bridge", "clay"]);
    assert!(serde_json::from_value::<Request>(positional).is_err());
    command["grant_id"] = json!(new_id());
    assert!(serde_json::from_value::<Request>(command).is_err());
    let row = w.identity.steward.as_ref().unwrap();
    let mut invalid = before.clone();
    invalid["identity"]["steward"] = json!([
        row.id,
        row.revision,
        row.created_at,
        row.updated_at,
        "",
        "",
        "owl",
        "star",
        "pine"
    ]);
    assert!(parse_import(&serde_json::to_vec(&invalid).unwrap()).is_err());
    assert_eq!(service.load_workspace().unwrap(), w);
    drop(service);
    let c = Connection::open(&db).unwrap();
    c.execute_batch("UPDATE stewards SET payload=json_set(payload,'$.name','invalid'||char(10),'$.revision',revision+1)").unwrap();
    assert!(WorkspaceService::open(&db, &backups).is_err());
    assert_eq!(
        c.query_row("SELECT revision FROM stewards", [], |r| r.get::<_, u32>(0))
            .unwrap(),
        2
    );
}

#[test]
fn identity_is_mandatory_in_v9_only_and_legacy_cannot_erase_a_steward_under_lock() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let initial = service.load_workspace().unwrap();
    let modern = RecordSet::from(&initial);
    for value in [
        json!(null),
        json!([null]),
        json!({}),
        json!({"steward":null, "unlocks":[]}),
    ] {
        let mut bad = serde_json::to_value(&modern).unwrap();
        bad["identity"] = value;
        assert!(parse_import(&serde_json::to_vec(&bad).unwrap()).is_err());
    }
    let saved = service.save_steward(input(&initial)).unwrap();
    let mut repo = Repository::open(&db, &backups).unwrap();
    let mut old = modern.clone();
    old.identity = None;
    assert!(parse_import(&encoded_records(&old).unwrap()).is_err());
    for version in (1..=8).rev() {
        old.schema_version = version;
        match version {
            8 => (),
            7 => old.routines = None,
            6 => old.flow = None,
            5 => old.inbox = None,
            4 => old.daily = None,
            3 => old.world = None,
            2 => old.study = None,
            1 => old.progress = None,
            _ => unreachable!(),
        }
        let mut invalid = serde_json::to_value(&old).unwrap();
        invalid["identity"] = json!({"steward":null});
        assert!(parse_import(&serde_json::to_vec(&invalid).unwrap()).is_err());
        let bytes = encoded_records(&old).unwrap();
        let (upgraded, source) = parse_import(&bytes).unwrap();
        assert_eq!(upgraded, modern);
        assert_eq!(source, version);
        let error = service
            .preview_import(&bytes, "old.json".into())
            .unwrap_err();
        assert_eq!(error.code, "unsafe_legacy_import");
        assert!(error.message.contains("steward"));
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
fn failed_steward_insert_rolls_back_restore_and_preserves_a_complete_backup() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let empty = service.export_bytes().unwrap();
    let first = service
        .save_steward(input(&service.load_workspace().unwrap()))
        .unwrap();
    let bytes = service.export_bytes().unwrap();
    let changed = service
        .save_steward(SaveStewardInput {
            name: "Dove".into(),
            ..input(&first)
        })
        .unwrap();
    let displaced = service.export_bytes().unwrap();
    let preview = service.preview_import(&bytes, "saved.json".into()).unwrap();
    assert_eq!(preview.schema_version, 9);
    assert_eq!(preview.incoming_counts.stewards, 1);
    assert_eq!(preview.current_counts.stewards, 1);
    let restore = RestoreInput {
        token: preview.token,
        expected_generation: preview.generation,
    };
    let c = Connection::open(&db).unwrap();
    c.execute_batch("CREATE TRIGGER fail_steward BEFORE INSERT ON stewards BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").unwrap();
    assert_eq!(
        service.restore_import(restore.clone()).unwrap_err().code,
        "storage_error"
    );
    assert_eq!(service.load_workspace().unwrap(), changed);
    assert!(fs::read_dir(&backups).unwrap().any(|entry| {
        let path = entry.unwrap().path();
        path.extension().is_some_and(|e| e == "json") && fs::read(path).unwrap() == displaced
    }));
    c.execute_batch("DROP TRIGGER fail_steward").unwrap();
    assert!(service.restore_import(restore).unwrap().backup_created);
    assert_eq!(service.export_bytes().unwrap(), bytes);
    let preview = service.preview_import(&empty, "empty.json".into()).unwrap();
    assert_eq!(preview.incoming_counts.stewards, 0);
    assert_eq!(preview.current_counts.stewards, 1);
    assert!(
        service
            .restore_import(RestoreInput {
                token: preview.token,
                expected_generation: preview.generation
            })
            .unwrap()
            .backup_created
    );
    assert_eq!(service.export_bytes().unwrap(), empty);
}

#[test]
fn failed_steward_migration_rolls_back_ddl_and_preserves_the_pre_upgrade_data() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("work.sqlite3");
    let backups = dir.path().join("backups");
    let mut service = WorkspaceService::open(&db, &backups).unwrap();
    let saved = service
        .create_project(CreateProjectInput {
            expected_generation: service.load_workspace().unwrap().generation,
            title: "Sample workspace".into(),
        })
        .unwrap();
    drop(service);
    let c = Connection::open(&db).unwrap();
    c.execute_batch("DROP TABLE stewards;
        PRAGMA user_version=9;
        CREATE TRIGGER steward_identity BEFORE UPDATE ON workspace_state BEGIN SELECT RAISE(ABORT,'synthetic'); END;").unwrap();
    assert!(WorkspaceService::open(&db, &backups).is_err());
    assert_eq!(
        c.pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .unwrap(),
        9
    );
    assert_eq!(
        read_legacy_snapshot(&c, 9).unwrap().projects,
        saved.projects
    );
    c.execute_batch("DROP TRIGGER steward_identity").unwrap();
    let reopened = WorkspaceService::open(&db, &backups).unwrap();
    assert_eq!(reopened.load_workspace().unwrap(), saved);
    assert_eq!(
        c.pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .unwrap(),
        10
    );
}

#[test]
fn steward_counts_toward_the_shared_record_limit() {
    let (empty, _) =
        parse_import(include_bytes!("../../../contracts/fixtures/empty-v1.json")).unwrap();
    let mut workspace = empty.into_workspace(new_id());
    workspace.identity.save(&input(&workspace)).unwrap();
    let mut full = RecordSet::from(&workspace);
    let time = now();
    full.projects = (0..MAX_RECORDS - 1)
        .map(|_| Project {
            id: new_id(),
            revision: 1,
            title: "Sample".into(),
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
