# Stage 4.11 — Daily-use Readiness

Start from Stage 4.10 at `d277cce`. Prepare a local Windows x64 candidate for a later, optional personal trial. Keep the existing daily workflow and the data it relies on intact.

## Candidate

- Use version `0.2.0` across the frontend, Rust, Tauri and both lockfiles. Show the version even if opening the workspace fails. Keep the normal identity `io.ascension.work`.
- Build the standard unsigned installer offline with the locked dependencies. Record the source revision, package size and hashes. Only install the uniquely identified verification package in a disposable directory.
- Keep database v10 and complete export v9. Preserve historical migrations, recovery points, command replay, evidence authority, study gates, BC accounting, River Reach and the original Chronicle.

## Daily workflow

1. Open Work, find the selected action, stop condition and note, then resume by keyboard. Keep long titles readable and allow controls to wrap.
2. Use Quick capture without changing focus in saved records. Check editing, checkpoint correction, Project Flow, routines, Weekly Review, draft protection and offline restart.
3. Distinguish the complete current export from an earlier daily recovery copy. On a failed status read, withdraw any previous assurance. Ignore responses for a superseded request. Keep recovery actions available after a read failure.
4. Keep **Cancel import** as the initial action. Associate the removal warning with both controls and place it beside the decision. Preview alone leaves records unchanged.

## Evidence and stopping point

Use synthetic records. Compare a previous build’s complete export before and after opening a copy of its SQLite profile and restarting. Check damaged backups, invalid restores, a separate return to an earlier point and preservation of newer work. Check keyboard focus and horizontal fit with enlarged text in WebView2.

Record the results and limits in the [verification report](../implementation/STAGE_4_11_VERIFICATION.md). Provide [candidate notes and a private trial guide](../implementation/DAILY_USE_TRIAL.md). No publishing, normal installation change, personal data collection, automatic update, telemetry, study enrollment or next stage is part of this work. See [ADR-0015](../decisions/ADR-0015-windows-candidate.md).
