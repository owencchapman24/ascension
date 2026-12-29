pub mod backup;
mod commands;
pub mod daily;
pub mod domain;
pub mod flow;
pub mod identity;
pub mod inbox;
pub mod progress;
mod restore_diagnostics;
#[cfg(test)]
mod restore_stress_tests;
pub mod routines;
pub mod service;
mod storage;
pub mod study;
pub mod world;

use tauri::Manager;

pub fn run() {
    let result = tauri::Builder::default()
        .setup(|app| {
            restore_diagnostics::configure_native(
                &app.config().identifier,
                app.path().app_data_dir().ok().as_deref(),
            );
            app.manage(commands::AppState::open(app.path().app_data_dir().ok()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::load_workspace,
            commands::load_world,
            commands::preview_world,
            commands::world_command,
            commands::set_construction_enabled,
            commands::create_schedule_epoch,
            commands::configure_study,
            commands::transition_study,
            commands::plan_opportunity,
            commands::plan_ordinary_opportunity,
            commands::set_objective_status,
            commands::reorder_objectives,
            commands::record_checkpoint,
            commands::change_flow,
            commands::change_routine,
            commands::save_steward,
            commands::create_capture,
            commands::update_capture,
            commands::promote_capture,
            commands::backup_status,
            commands::retry_backup,
            commands::preview_recovery,
            commands::export_recovery,
            commands::record_opportunity_outcome,
            commands::record_study_exposure,
            commands::record_study_burden,
            commands::record_study_reflection,
            commands::create_project,
            commands::update_project,
            commands::create_objective,
            commands::update_objective,
            commands::select_objective,
            commands::save_work,
            commands::export_workspace,
            commands::preview_import,
            commands::restore_import,
            commands::save_criterion,
            commands::lock_criterion,
            commands::record_evidence,
            commands::review_progress,
            commands::accept_progress,
            commands::correct_acceptance,
            commands::reject_review,
        ])
        .run(tauri::generate_context!());
    if result.is_err() {
        rfd::MessageDialog::new()
            .set_title("Ascension could not start")
            .set_description("The desktop window could not open. Your saved records have not been replaced. Check that WebView2 is installed, then reopen Ascension.")
            .set_level(rfd::MessageLevel::Error)
            .show();
    }
}
