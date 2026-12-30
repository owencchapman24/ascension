# Stage 4.9 verification

The [Usability and Reliability](../specs/STAGE_4_9.md) changes start at the Stage 4.8 merge `3a52e32`. Application source for the checks below is `ff06d12`. The local Windows x64 environment used Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44, Windows SDK 10.0.26100 and WebView2 159.0.4402.78. All test data was synthetic.

## Automated checks

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript projects passed |
| `npm.cmd test` | 270 passed in 18 files, up from 234 in 16 files |
| `npm.cmd test -- --sequence.shuffle --sequence.seed=49` | All 270 passed again in shuffled order |
| `npm.cmd run build` | Passed as part of the Windows build, 64 modules transformed |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 245 passed, four optional benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` | All 13 verification modules passed |

Cargo ran with one build job. The incremental cache reported a filesystem hard-link limitation and copied the affected files. The Rust checks included disposable SQLite databases. No dependency, storage, command or workflow changes were needed.

## Regressions covered

- An old focus read could supersede a newer one. Refreshing saved records could remove an evidence or opportunity draft. Tests now exercise both response orders, a changed focus, and a changed project or objective with a reused revision. Checking an unrelated change leaves a next-action draft intact and sends no write until the next explicit save.
- Switching how to start work could hide a partially written smaller entry and remove its unload warning. Tests exercise rest, resumption, alternative priorities and cancellation. Collapsed progress and opportunity sections reopen at an enabled field.
- Two drafts can coexist. Tests cover returning from Chronicle, a combined reload warning, focus return, a failed reload and an external study start that withholds World until a later pause. Study tests cover draft exclusivity, stale options, live cues and guarded activation.
- Dialog tests include a programmatically focused history row, a removed control, a fully disabled dialog, text composition and a missing launcher.
- World tests cover edits during delayed previews, a failed preview, chapter replacement or removal, confirmation invalidation and a failed read after a confirmed write. A read retry cannot submit a second construction command.

## Installed Windows checks

The first isolated run stopped after 11 checks. A Windows Save dialog did not show the expected initial filename within the harness deadline. The helper refused to confirm the destination. The temporary executable was removed. A fresh run used a new verification identifier and profile with the same source and checks. The cause of the initial timeout remains undetermined.

The second x64 NSIS run of `scripts/verify-native.ps1 -RestoreStress` used the local harness at `891fae9`. All 159 installed checks passed, including 124 before extended restore testing. The harness recorded 64 launches reaching Work, 135 native file dialog operations and 64 offline checks. On every offline check, WebView2 reached the loopback control while online, failed to reach it when offline and reloaded the same saved workspace. The installer hash matched the verification record. The harness uninstalled the temporary package and the executable was absent afterward.

### Stage 4.9 scenarios

- At 660 × 850, Chronicle displayed both return buttons without horizontal overflow. Keyboard navigation restored the exact next-action text and edited placements. The reload dialog named both drafts and initially focused **Keep editing**. Escape preserved both. Explicit discard and reload removed both without changing the saved workspace.
- A cancelable synthetic `beforeunload` event was blocked while editing and allowed after discard. This checks the event handler only. The operating system or host may close without prompting.
- A second command changed the saved layout in a completed River Compact sandbox. The old draft still listed two Embassy placements with saving disabled. Discard kept the competing layout and the first Chronicle ending.
- Discarding a new schedule with Enter returned focus to its empty label and preserved the entire workspace. In routine history, Tab from the last row returned to **Current** and Shift+Tab returned to **Close routines**.

Screenshots of the two drafts, the combined warning and the conflicting layout were inspected locally. Screenshots, installers, synthetic exports, logs and disposable databases remain outside Git.

### Recovery and restore stress

Pre- and post-migration exports matched byte for byte for Inbox, Project Flow, routines and identity. The complete v9 export contained 18 objectives, two checkpoints, 17 ledger entries, two routines, three occurrences, one steward, six funded sites and the Beacon Mesh ending. The second profile, recovered and reopened snapshots, empty and corrupt primary recoveries and final export all matched its 239,950 bytes.

All 17 confirmed attempts had diagnostics. Twelve fresh profiles, a recovery restore and two repaired fixtures passed the restart checks. The stress input used compact JSON with no change to the synthetic timestamps. A separate comparison of the 15 formatted exports after restart matched the complete export byte for byte.

A blocked backup directory produced `backup_failed`. A forced SQLite abort produced `storage_error`. Both rejected operations left the exact destination unchanged. There were zero unexpected failures in this run.

### SHA-256 values from the passing run

| Artifact | SHA-256 |
| --- | --- |
| Verification installer | `F3F2248FD1EE5A5574400DA4178B0A415A836405746C99F6ED209885A7B69422` |
| Installed executable | `7DE5D9F99DF058A1A582E797DF693093D76A3B7AD0B78ABF333F066A5B07A9B5` |
| Complete export | `46F831F3905D216BE32601FF1EF2A6C650E0B4F40C30178CB1B8FCDE876E56D7` |
| Installed verification report | `76455D23E10C53AAD8DD197B61DCF1CFCB950F4F32DDDEA57F295FEF5421C28E` |
| Restore stress report | `A8D7ADB7752CAC6183705FB0D46B112A8DB2A2198716CC916D03B2F67B63F567` |

## Pre-PR review

Review found that an earlier failed World operation could be retried after the user opened a new layout, changed a placement or cancelled a confirmation. A delayed reply could also replace a newer workspace that withheld World during a study. Retries now require the current preview and confirmation where applicable. Valid retries keep the original command ID. Construction and ending confirmations use the shared dialog so focus stays inside while saving.

The study draft comparison now ignores the passage of time from pending to missing while still checking saved plans and observations. Opportunity refreshes schedule the next time boundary independently of the current read. A superseded read during an export no longer stops the following cue.

On application source `a3f6f1e`, both TypeScript projects, the production build and all 280 frontend tests passed, including ten new regressions. The locked offline Rust suite passed 245 tests with four optional benchmarks ignored. The first sandboxed attempt could not create two disposable Windows junctions. Both tests passed in the full rerun with junction access. The hashes in the preceding section identify the original installed build.

## Limits

These checks cover one Windows environment with synthetic data. Offline controls apply to WebView2. This run cannot rule out intermittent file dialog delays or demonstrate physical power-loss resilience, screen-reader compatibility or human productivity effects. It involved no real study, normal installation upgrade, hosted CI or publication.
