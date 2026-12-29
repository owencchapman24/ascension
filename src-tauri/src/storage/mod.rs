pub(crate) mod json;
use crate::domain::*;
use crate::{daily, flow, identity, inbox, progress, routines, study, world};
use rusqlite::{Connection, MAIN_DB, OpenFlags, TransactionBehavior, params};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::Duration;

const RECORDS_MIGRATION: &str = include_str!("../../migrations/001_records.sql");
const STATE_MIGRATION: &str = include_str!("../../migrations/002_workspace_state.sql");
const PROGRESS_MIGRATION: &str = include_str!("../../migrations/003_progress.sql");
const STUDY_MIGRATION: &str = include_str!("../../migrations/004_study.sql");
const WORLD_MIGRATION: &str = include_str!("../../migrations/005_world.sql");
const DAILY_MIGRATION: &str = include_str!("../../migrations/006_daily.sql");
const INBOX_MIGRATION: &str = include_str!("../../migrations/007_inbox.sql");
const FLOW_MIGRATION: &str = include_str!("../../migrations/008_flow.sql");
const ROUTINES_MIGRATION: &str = include_str!("../../migrations/009_routines.sql");
const IDENTITY_MIGRATION: &str = include_str!("../../migrations/010_identity.sql");
pub(crate) const DB_SCHEMA_VERSION: u32 = 10;

#[cfg(test)]
mod flow_tests;
#[cfg(test)]
mod identity_tests;
#[cfg(test)]
mod inbox_tests;
#[cfg(test)]
mod routine_tests;

pub(crate) struct Repository {
    backup: crate::backup::BackupManager,
    connection: Connection,
}

fn storage<T>(result: rusqlite::Result<T>) -> Result<T, CommandError> {
    result.map_err(|error| {
        crate::restore_diagnostics::sqlite(&error);
        match error.sqlite_error_code() {
            Some(rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked) => {
                CommandError::new(
                    "busy",
                    "The local database is busy. Try again after the other operation finishes.",
                )
            }
            _ => CommandError::storage(),
        }
    })
}

fn ensure_empty(connection: &Connection) -> Result<(), CommandError> {
    let objects: i64 = storage(connection.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE name NOT GLOB 'sqlite_*'",
        [],
        |row| row.get(0),
    ))?;
    if objects != 0 {
        return Err(CommandError::new(
            "storage_error",
            "The existing database has an unrecognized schema. It has not been replaced.",
        ));
    }
    Ok(())
}

fn check_database(
    connection: &Connection,
    allow_initialization: bool,
) -> Result<u32, CommandError> {
    let version: u32 =
        storage(connection.pragma_query_value(None, "user_version", |row| row.get(0)))?;
    if version > DB_SCHEMA_VERSION {
        return Err(CommandError::new(
            "unsupported_schema",
            "This workspace was created by a newer app version. It has not been changed.",
        ));
    }
    if version == 0 {
        ensure_empty(connection)?;
        if !allow_initialization {
            // SQLite treats an existing zero-length file as a new database.
            // Only a genuinely new path can initialize without explicit recovery.
            return Err(CommandError::new(
                "storage_error",
                "The existing workspace is empty or uninitialized. It has not been recreated. Export a verified recovery copy before choosing a fresh profile.",
            ));
        }
    }
    let check: String = storage(connection.query_row("PRAGMA quick_check", [], |row| row.get(0)))?;
    if check != "ok" {
        return Err(CommandError::storage());
    }
    let broken: i64 = storage(connection.query_row(
        "SELECT COUNT(*) FROM pragma_foreign_key_check",
        [],
        |row| row.get(0),
    ))?;
    if broken != 0 {
        return Err(CommandError::storage());
    }
    Ok(version)
}

impl Repository {
    pub(crate) fn open(path: &Path, backup_dir: &Path) -> Result<Self, CommandError> {
        if let Some(parent) = path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            fs::create_dir_all(parent).map_err(|_| CommandError::storage())?;
        }
        let existed = path.try_exists().map_err(|_| CommandError::storage())?;
        if existed {
            // A writable connection can checkpoint committed WAL on close, even
            // when opening the workspace later fails. Inspect physical integrity
            // read-only first so a damaged primary/WAL family is left available
            // for explicit recovery. One snapshot keeps these checks consistent.
            let preflight = storage(Connection::open_with_flags(
                path,
                OpenFlags::SQLITE_OPEN_READ_ONLY,
            ))?;
            storage(preflight.busy_timeout(Duration::from_secs(5)))?;
            let snapshot = storage(preflight.unchecked_transaction())?;
            check_database(&snapshot, false)?;
            storage(snapshot.commit())?;
        }
        let mut connection = storage(Connection::open(path))?;
        storage(connection.busy_timeout(Duration::from_secs(5)))?;
        // Recheck on the writable connection; preflight does not authorize later
        // state blindly if another process changed the database between opens.
        let version = check_database(&connection, !existed)?;
        storage(connection.pragma_update(None, "foreign_keys", "ON"))?;
        if version < DB_SCHEMA_VERSION {
            let transaction =
                storage(connection.transaction_with_behavior(TransactionBehavior::Immediate))?;
            let locked_version: u32 =
                storage(transaction.pragma_query_value(None, "user_version", |row| row.get(0)))?;
            if locked_version > DB_SCHEMA_VERSION {
                return Err(CommandError::new(
                    "unsupported_schema",
                    "This workspace was created by a newer app version. It has not been changed.",
                ));
            }
            if (1..DB_SCHEMA_VERSION).contains(&locked_version) {
                // A second read-only connection snapshots committed data while this
                // connection's IMMEDIATE lock excludes other database writers.
                let source = storage(Connection::open_with_flags(
                    path,
                    OpenFlags::SQLITE_OPEN_READ_ONLY,
                ))?;
                migration_backup(&source, backup_dir, locked_version)?;
            }
            if locked_version < 2 {
                if locked_version == 0 {
                    ensure_empty(&transaction)?;
                    storage(transaction.execute_batch(RECORDS_MIGRATION))?;
                }
                storage(transaction.execute_batch(STATE_MIGRATION))?;
                storage(transaction.execute("INSERT INTO workspace_state(singleton,generation,selected_objective_id) VALUES (1,?1,NULL)", [new_id()]))?;
                storage(transaction.pragma_update(None, "user_version", 2))?;
            }
            if locked_version < 3 {
                // The original criterion bytes are copied before dropping the old
                // column. Any validation/DDL failure rolls the complete upgrade back.
                storage(transaction.execute_batch(PROGRESS_MIGRATION))?;
                progress::migrate_legacy(&transaction)?;
                storage(
                    transaction.execute_batch("ALTER TABLE objectives DROP COLUMN criterion;"),
                )?;
                storage(transaction.pragma_update(None, "user_version", 3))?;
            }
            if locked_version < 4 {
                storage(transaction.execute_batch(STUDY_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", 4))?;
            }
            if locked_version < 5 {
                storage(transaction.execute_batch(WORLD_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", 5))?;
            }
            if locked_version < 6 {
                storage(transaction.execute_batch(DAILY_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", 6))?;
            }
            if locked_version < 7 {
                storage(transaction.execute_batch(INBOX_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", 7))?;
            }
            if locked_version < 8 {
                storage(transaction.execute_batch(FLOW_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", 8))?;
            }
            if locked_version < 9 {
                storage(transaction.execute_batch(ROUTINES_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", 9))?;
            }
            if locked_version < 10 {
                storage(transaction.execute_batch(IDENTITY_MIGRATION))?;
                storage(transaction.pragma_update(None, "user_version", DB_SCHEMA_VERSION))?;
            }
            read_workspace(&transaction)?;
            storage(transaction.commit())?;
        }
        storage(connection.pragma_update(None, "journal_mode", "WAL"))?;
        storage(connection.pragma_update(None, "synchronous", "FULL"))?;
        let repository = Self {
            connection,
            backup: crate::backup::BackupManager::new(path, backup_dir),
        };
        repository.load()?;
        Ok(repository)
    }

    pub(crate) fn load(&self) -> Result<Workspace, CommandError> {
        // Keep generation, selection and all collections in one consistent read snapshot.
        let transaction = storage(self.connection.unchecked_transaction())?;
        let workspace = read_workspace(&transaction)?;
        storage(transaction.commit())?;
        Ok(workspace)
    }

    pub(crate) fn backup_manager(&self) -> &crate::backup::BackupManager {
        &self.backup
    }

    pub(crate) fn world_view(&self) -> Result<world::WorldView, CommandError> {
        let transaction = storage(self.connection.unchecked_transaction())?;
        let view = world::view(&transaction)?;
        storage(transaction.commit())?;
        Ok(view)
    }

    pub(crate) fn world_preview(
        &self,
        input: world::WorldPreviewInput,
    ) -> Result<world::WorldPreview, CommandError> {
        let transaction = storage(self.connection.unchecked_transaction())?;
        let preview = world::preview(&transaction, input)?;
        storage(transaction.commit())?;
        Ok(preview)
    }

    pub(crate) fn change<F>(
        &mut self,
        expected_generation: &str,
        change: F,
    ) -> Result<Workspace, CommandError>
    where
        F: FnOnce(&mut Workspace) -> Result<bool, CommandError>,
    {
        valid_id(expected_generation)?;
        let before_changes = self.connection.total_changes();
        let transaction = storage(
            self.connection
                .transaction_with_behavior(TransactionBehavior::Immediate),
        )?;
        let before = read_workspace(&transaction)?;
        if before.generation != expected_generation {
            return Err(CommandError::conflict());
        }
        let mut workspace = before.clone();
        if change(&mut workspace)? {
            workspace.generation = new_id();
            apply_workspace_changes(&transaction, &before, &workspace)?;
            workspace.progress = progress::read(&transaction)?;
            let mut records = RecordSet::from(&workspace);
            records.normalize();
            validate_records(&records)?;
            workspace = records.into_workspace(workspace.generation);
        }
        storage(transaction.commit())?;
        if self.connection.total_changes() != before_changes {
            self.backup.data_changed();
        }
        Ok(workspace)
    }

    // Progress helpers own authority and replay checks, including replay before
    // stale-generation checks. No frontend-visible success precedes this commit.
    pub(crate) fn progress_change<T, F>(
        &mut self,
        change: F,
    ) -> Result<(Workspace, T), CommandError>
    where
        F: FnOnce(&Connection) -> Result<T, CommandError>,
    {
        let before_changes = self.connection.total_changes();
        let transaction = storage(
            self.connection
                .transaction_with_behavior(TransactionBehavior::Immediate),
        )?;
        let result = change(&transaction)?;
        // Check the proposed state once and preserve actionable capacity errors.
        let workspace = read_workspace_rows(&transaction, DB_SCHEMA_VERSION)?;
        validate_records(&RecordSet::from(&workspace))?;
        storage(transaction.commit())?;
        if self.connection.total_changes() != before_changes {
            self.backup.data_changed();
        }
        Ok((workspace, result))
    }

    pub(crate) fn restore(
        &mut self,
        expected_generation: &str,
        records: RecordSet,
        backup_dir: &Path,
        source_schema: u32,
    ) -> Result<RestoreResult, CommandError> {
        use crate::restore_diagnostics as diagnostic;
        diagnostic::phase("begin_transaction");
        let transaction = storage(
            self.connection
                .transaction_with_behavior(TransactionBehavior::Immediate),
        )?;
        diagnostic::transaction("active");
        let replacement = (|| {
            diagnostic::phase("read_destination");
            let current = read_workspace(&transaction)?;
            diagnostic::phase("validate_replacement");
            if current.generation != expected_generation {
                return Err(CommandError::conflict());
            }
            current.ensure_can_restore(source_schema)?;
            validate_records(&records)?;
            if RecordSet::from(&current) == records {
                diagnostic::unchanged();
                return Ok(RestoreResult {
                    workspace: current,
                    backup_created: false,
                    unchanged: true,
                });
            }
            // The write lock binds the backup to precisely the state this restore replaces.
            write_restore_backup(&current, backup_dir)?;
            diagnostic::backup_created();
            let workspace = records.into_workspace(new_id());
            replace_workspace_for_restore(&transaction, &workspace)?;
            Ok(RestoreResult {
                workspace,
                backup_created: true,
                unchanged: false,
            })
        })();
        let result = match replacement {
            Ok(result) => result,
            Err(error) => {
                rollback_restore(transaction);
                return Err(error);
            }
        };
        diagnostic::phase("commit");
        // Execute the same COMMIT used by Transaction::commit, retaining the
        // guard long enough to observe cleanup if SQLite rejects this commit.
        if let Err(error) = storage(transaction.execute_batch("COMMIT")) {
            rollback_restore(transaction);
            return Err(error);
        }
        diagnostic::transaction("committed");
        drop(transaction);
        if !result.unchanged {
            self.backup.data_changed();
        }
        Ok(result)
    }
}

fn rollback_restore(transaction: rusqlite::Transaction<'_>) {
    if transaction.is_autocommit() {
        crate::restore_diagnostics::transaction("ended_before_explicit_rollback");
    } else {
        match transaction.rollback() {
            Ok(()) => crate::restore_diagnostics::transaction("rolled_back"),
            Err(error) => crate::restore_diagnostics::rollback_error(&error),
        }
    }
}

fn migration_backup(
    connection: &Connection,
    backup_dir: &Path,
    expected_version: u32,
) -> Result<(), CommandError> {
    fs::create_dir_all(backup_dir).map_err(|_| CommandError::backup())?;
    let path = backup_dir.join(format!("before-migration-{}.sqlite3", new_id()));
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| CommandError::backup())?;
    drop(file);
    connection
        .backup(MAIN_DB, &path, None)
        .map_err(|_| CommandError::backup())?;
    let backup = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|_| CommandError::backup())?;
    // A backup is a standalone recovery file, even when the source uses WAL.
    backup
        .pragma_update(None, "journal_mode", "DELETE")
        .map_err(|_| CommandError::backup())?;
    let check: String = backup
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .map_err(|_| CommandError::backup())?;
    let version: u32 = backup
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|_| CommandError::backup())?;
    if check != "ok" || version != expected_version {
        return Err(CommandError::backup());
    }
    drop(backup);
    OpenOptions::new()
        .write(true)
        .open(&path)
        .and_then(|file| file.sync_all())
        .map_err(|_| CommandError::backup())
}

fn write_restore_backup(workspace: &Workspace, backup_dir: &Path) -> Result<(), CommandError> {
    use crate::restore_diagnostics as diagnostic;
    fn failure(error: std::io::Error) -> CommandError {
        diagnostic::filesystem(&error);
        CommandError::backup()
    }
    diagnostic::phase("encode_displaced_backup");
    let bytes = encoded_records(&RecordSet::from(workspace)).map_err(|_| CommandError::backup())?;
    diagnostic::phase("create_backup_directory");
    fs::create_dir_all(backup_dir).map_err(failure)?;
    let path = backup_dir.join(format!("before-restore-{}.json", new_id()));
    diagnostic::phase("create_displaced_backup");
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(failure)?;
    diagnostic::phase("write_displaced_backup");
    file.write_all(&bytes).map_err(failure)?;
    diagnostic::phase("flush_displaced_backup");
    file.flush().map_err(failure)?;
    diagnostic::phase("sync_displaced_backup");
    file.sync_all().map_err(failure)
}

pub(crate) fn read_workspace(connection: &Connection) -> Result<Workspace, CommandError> {
    let workspace = read_workspace_rows(connection, DB_SCHEMA_VERSION)?;
    validate_records(&RecordSet::from(&workspace)).map_err(|_| CommandError::storage())?;
    Ok(workspace)
}

/// Older daily snapshots keep their original interchange version so a
/// recovery preview cannot present missing collections as empty ones.
pub(crate) fn read_legacy_snapshot(
    connection: &Connection,
    version: u32,
) -> Result<RecordSet, CommandError> {
    if !(6..DB_SCHEMA_VERSION).contains(&version) {
        return Err(CommandError::storage());
    }
    let has_newer_tables: bool = storage(connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='stewards'
          OR (?1<9 AND name IN ('routine_definitions','routine_occurrences'))
          OR (?1<8 AND name IN ('flow_steps','flow_references','flow_action_owner'))
          OR (?1=6 AND name IN ('captures','capture_commands')))",
        [version],
        |row| row.get(0),
    ))?;
    if has_newer_tables {
        return Err(CommandError::storage());
    }
    let workspace = read_workspace_rows(connection, version)?;
    let mut records = RecordSet::from(&workspace);
    records.schema_version = version - 1;
    if version == 6 {
        records.inbox = None;
    }
    if version < 8 {
        records.flow = None;
    }
    if version < 9 {
        records.routines = None;
    }
    records.identity = None;
    validate_records(&records)?;
    Ok(records)
}

fn read_workspace_rows(connection: &Connection, version: u32) -> Result<Workspace, CommandError> {
    let (generation, selected_objective_id): (String, Option<String>) =
        storage(connection.query_row(
            "SELECT generation,selected_objective_id FROM workspace_state WHERE singleton=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        ))?;
    let projects = {
        let mut statement =
            storage(connection.prepare(
                "SELECT id,title,revision,created_at,updated_at FROM projects ORDER BY id",
            ))?;
        let rows = storage(statement.query_map([], |row| {
            Ok(Project {
                id: row.get(0)?,
                title: row.get(1)?,
                revision: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
            })
        }))?;
        storage(rows.collect::<rusqlite::Result<Vec<_>>>())?
    };
    let objectives = {
        let mut statement = storage(connection.prepare("SELECT o.id,o.project_id,o.title,c.description,o.revision,o.created_at,o.updated_at FROM objectives o LEFT JOIN progress_parents p ON p.id=o.id LEFT JOIN criterion_versions c ON c.criterion_lineage_id=p.primary_lineage_id AND c.criterion_version=(SELECT MAX(cv.criterion_version) FROM criterion_versions cv WHERE cv.criterion_lineage_id=p.primary_lineage_id) ORDER BY o.id"))?;
        let rows = storage(statement.query_map([], |row| {
            Ok(Objective {
                id: row.get(0)?,
                project_id: row.get(1)?,
                title: row.get(2)?,
                criterion: row.get(3)?,
                revision: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        }))?;
        storage(rows.collect::<rusqlite::Result<Vec<_>>>())?
    };
    let actions = {
        let mut statement = storage(connection.prepare("SELECT id,objective_id,description,stop_condition,revision,created_at,updated_at FROM actions ORDER BY id"))?;
        let rows = storage(statement.query_map([], |row| {
            Ok(NextAction {
                id: row.get(0)?,
                objective_id: row.get(1)?,
                description: row.get(2)?,
                stop_condition: row.get(3)?,
                revision: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        }))?;
        storage(rows.collect::<rusqlite::Result<Vec<_>>>())?
    };
    let notes = {
        let mut statement = storage(connection.prepare(
            "SELECT id,objective_id,text,revision,created_at,updated_at FROM notes ORDER BY id",
        ))?;
        let rows = storage(statement.query_map([], |row| {
            Ok(ResumptionNote {
                id: row.get(0)?,
                objective_id: row.get(1)?,
                text: row.get(2)?,
                revision: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        }))?;
        storage(rows.collect::<rusqlite::Result<Vec<_>>>())?
    };
    let workspace = Workspace {
        generation,
        selected_objective_id,
        projects,
        objectives,
        actions,
        notes,
        progress: progress::read(connection)?,
        study: study::read(connection)?,
        world: world::read(connection)?,
        daily: daily::read(connection)?,
        inbox: if version >= 7 {
            inbox::read(connection)?
        } else {
            inbox::InboxState::default()
        },
        flow: if version >= 8 {
            flow::read(connection)?
        } else {
            flow::FlowState::default()
        },
        routines: if version >= 9 {
            routines::read(connection)?
        } else {
            routines::RoutineState::default()
        },
        identity: if version >= 10 {
            identity::read(connection)?
        } else {
            identity::IdentityState::default()
        },
    };
    valid_id(&workspace.generation).map_err(|_| CommandError::storage())?;
    Ok(workspace)
}

// Ordinary edits preserve rows so dependent records and their foreign keys survive.
// The service owns transitions; this writer only persists the validated difference.
pub(crate) fn apply_workspace_changes(
    connection: &Connection,
    before: &Workspace,
    after: &Workspace,
) -> Result<(), CommandError> {
    let projects: HashMap<_, _> = before.projects.iter().map(|row| (&row.id, row)).collect();
    let objectives: HashMap<_, _> = before.objectives.iter().map(|row| (&row.id, row)).collect();
    let actions: HashMap<_, _> = before.actions.iter().map(|row| (&row.id, row)).collect();
    let notes: HashMap<_, _> = before.notes.iter().map(|row| (&row.id, row)).collect();

    // There are no ordinary project/objective/action deletion transitions. Fail
    // closed if a future caller attempts one instead of silently dropping data.
    if after
        .projects
        .iter()
        .filter(|row| projects.contains_key(&row.id))
        .count()
        != projects.len()
        || after
            .objectives
            .iter()
            .filter(|row| objectives.contains_key(&row.id))
            .count()
            != objectives.len()
        || after
            .actions
            .iter()
            .filter(|row| actions.contains_key(&row.id))
            .count()
            != actions.len()
    {
        return Err(CommandError::invalid(
            "Ordinary edits cannot remove projects, objectives, or actions.",
        ));
    }

    for project in &after.projects {
        match projects.get(&project.id) {
            Some(previous) if *previous == project => {}
            Some(_) => {
                storage(connection.execute(
                    "UPDATE projects SET title=?2,revision=?3,created_at=?4,updated_at=?5 WHERE id=?1",
                    params![project.id, project.title, project.revision, project.created_at, project.updated_at],
                ))?;
            }
            None => {
                storage(connection.execute(
                    "INSERT INTO projects(id,title,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5)",
                    params![project.id, project.title, project.revision, project.created_at, project.updated_at],
                ))?;
            }
        }
    }
    for objective in &after.objectives {
        match objectives.get(&objective.id) {
            Some(previous) if *previous == objective => {}
            Some(_) => {
                storage(connection.execute(
                    "UPDATE objectives SET project_id=?2,title=?3,revision=?4,created_at=?5,updated_at=?6 WHERE id=?1",
                    params![objective.id, objective.project_id, objective.title, objective.revision, objective.created_at, objective.updated_at],
                ))?;
            }
            None => {
                storage(connection.execute(
                    "INSERT INTO objectives(id,project_id,title,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6)",
                    params![objective.id, objective.project_id, objective.title, objective.revision, objective.created_at, objective.updated_at],
                ))?;
            }
        }
    }
    for action in &after.actions {
        match actions.get(&action.id) {
            Some(previous) if *previous == action => {}
            Some(_) => {
                storage(connection.execute(
                    "UPDATE actions SET objective_id=?2,description=?3,stop_condition=?4,revision=?5,created_at=?6,updated_at=?7 WHERE id=?1",
                    params![action.id, action.objective_id, action.description, action.stop_condition, action.revision, action.created_at, action.updated_at],
                ))?;
            }
            None => {
                storage(connection.execute(
                    "INSERT INTO actions(id,objective_id,description,stop_condition,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
                    params![action.id, action.objective_id, action.description, action.stop_condition, action.revision, action.created_at, action.updated_at],
                ))?;
            }
        }
    }
    let remaining_notes: HashMap<_, _> = after.notes.iter().map(|row| (&row.id, row)).collect();
    for note in &before.notes {
        if !remaining_notes.contains_key(&note.id) {
            // Clearing the optional note is the only ordinary record deletion.
            storage(connection.execute("DELETE FROM notes WHERE id=?1", [&note.id]))?;
        }
    }
    for note in &after.notes {
        match notes.get(&note.id) {
            Some(previous) if *previous == note => {}
            Some(_) => {
                storage(connection.execute(
                    "UPDATE notes SET objective_id=?2,text=?3,revision=?4,created_at=?5,updated_at=?6 WHERE id=?1",
                    params![note.id, note.objective_id, note.text, note.revision, note.created_at, note.updated_at],
                ))?;
            }
            None => {
                storage(connection.execute(
                    "INSERT INTO notes(id,objective_id,text,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6)",
                    params![note.id, note.objective_id, note.text, note.revision, note.created_at, note.updated_at],
                ))?;
            }
        }
    }
    if before.flow != after.flow {
        flow::sync(connection, &before.flow, &after.flow)?;
    }
    if before.routines != after.routines {
        routines::sync(connection, &before.routines, &after.routines)?;
    }
    if before.identity != after.identity {
        identity::sync(connection, &before.identity, &after.identity)?;
    }
    // A selection-only change reaches just this statement; no record is touched.
    storage(connection.execute(
        "UPDATE workspace_state SET generation=?1,selected_objective_id=?2 WHERE singleton=1",
        params![after.generation, after.selected_objective_id],
    ))?;
    // Ordinary creation and capture promotion initialize the same planning,
    // parent, draft criterion and reward slot rows in the caller's transaction.
    if before.daily.objectives != after.daily.objectives {
        daily::sync(connection, &before.daily, &after.daily)?;
    }
    if before.objectives != after.objectives {
        progress::sync_objectives(connection, &before.objectives, &after.objectives)?;
    }
    Ok(())
}

// Explicit confirmed restore is the sole whole-workspace replacement path. Its
// caller validates the import and creates a recovery backup before reaching here.
fn replace_workspace_for_restore(
    connection: &Connection,
    workspace: &Workspace,
) -> Result<(), CommandError> {
    use crate::restore_diagnostics as diagnostic;
    diagnostic::phase("clear_identity");
    identity::clear(connection)?;
    diagnostic::phase("clear_routines");
    routines::clear(connection)?;
    diagnostic::phase("clear_flow");
    flow::clear(connection)?;
    diagnostic::phase("clear_inbox");
    inbox::clear(connection)?;
    diagnostic::phase("clear_daily");
    daily::clear(connection)?;
    diagnostic::phase("clear_world");
    world::clear(connection)?;
    diagnostic::phase("clear_study");
    study::clear(connection)?;
    diagnostic::phase("clear_progress");
    progress::clear(connection)?;
    diagnostic::phase("clear_work");
    storage(connection.execute_batch("UPDATE workspace_state SET selected_objective_id=NULL; DELETE FROM notes; DELETE FROM actions; DELETE FROM objectives; DELETE FROM projects;"))?;
    {
        diagnostic::phase("insert_projects");
        let mut statement = storage(connection.prepare(
            "INSERT INTO projects(id,title,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5)",
        ))?;
        for project in &workspace.projects {
            storage(statement.execute(params![
                project.id,
                project.title,
                project.revision,
                project.created_at,
                project.updated_at
            ]))?;
        }
    }
    {
        diagnostic::phase("insert_objectives");
        let mut statement = storage(connection.prepare("INSERT INTO objectives(id,project_id,title,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6)"))?;
        for objective in &workspace.objectives {
            storage(statement.execute(params![
                objective.id,
                objective.project_id,
                objective.title,
                objective.revision,
                objective.created_at,
                objective.updated_at
            ]))?;
        }
    }
    {
        diagnostic::phase("insert_actions");
        let mut statement = storage(connection.prepare("INSERT INTO actions(id,objective_id,description,stop_condition,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)"))?;
        for action in &workspace.actions {
            storage(statement.execute(params![
                action.id,
                action.objective_id,
                action.description,
                action.stop_condition,
                action.revision,
                action.created_at,
                action.updated_at
            ]))?;
        }
    }
    {
        diagnostic::phase("insert_notes");
        let mut statement = storage(connection.prepare("INSERT INTO notes(id,objective_id,text,revision,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6)"))?;
        for note in &workspace.notes {
            storage(statement.execute(params![
                note.id,
                note.objective_id,
                note.text,
                note.revision,
                note.created_at,
                note.updated_at
            ]))?;
        }
    }
    diagnostic::phase("restore_progress");
    progress::restore(connection, &workspace.progress)?;
    diagnostic::phase("restore_study");
    study::restore(connection, &workspace.study)?;
    diagnostic::phase("restore_world");
    world::restore(connection, &workspace.world)?;
    diagnostic::phase("restore_daily");
    daily::restore(connection, &workspace.daily)?;
    diagnostic::phase("restore_inbox");
    inbox::restore(connection, &workspace.inbox)?;
    diagnostic::phase("restore_flow");
    flow::restore(connection, &workspace.flow)?;
    diagnostic::phase("restore_routines");
    routines::restore(connection, &workspace.routines)?;
    diagnostic::phase("restore_identity");
    identity::sync(
        connection,
        &identity::IdentityState::default(),
        &workspace.identity,
    )?;
    diagnostic::phase("update_workspace_state");
    storage(connection.execute(
        "UPDATE workspace_state SET generation=?1,selected_objective_id=?2 WHERE singleton=1",
        params![workspace.generation, workspace.selected_objective_id],
    ))?;
    Ok(())
}
