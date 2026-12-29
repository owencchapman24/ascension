# Stage 4.6B verification

The Project Flow branch starts at the merge of PR #7 (`9729c56`). Tests used synthetic records on Windows x64 and local Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44 and the Windows 10.0.26100 SDK. No new packages, lockfile changes, hosted workflow changes or edits to migrations 001–007 were needed.

## Checks on the local branch

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Passed both projects |
| `npm.cmd test` | 176 passed in ten files after review |
| `npm.cmd run build` | Passed with 48 modules transformed |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 219 passed, four opt-in performance benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` | Passed for all nine native test modules |

Cargo used one build job. The complete Windows suite ran with junction creation available. Cargo fell back to copying some incremental cache files when hard links were unavailable. The first compilation check ran while the storage test module was still being created. The completed source passed all targets. A keyboard assertion initially checked the active element before the scheduled focus change. The test now waits for the expected row to receive focus.

## What was exercised

- **One current action.** Switching retains the action ID and increments its revision, even when wording matches. The outgoing step keeps its blocker or completion. The selected step has no duplicate text. A first selection closes the queue gap. Editing Work and recording a checkpoint each update the same action. Earlier opportunities and checkpoints retain their exact content.
- **Concurrency and rollback.** Independent SQLite connections raced to switch actions. Exactly one succeeded. A forced failure while writing the selected step rolled back the saved action, outgoing step and generation. Retrying the original request after rollback succeeded. Repeating the committed request returned a conflict.
- **Boundaries.** Tests reject malformed payloads, incomplete or duplicate step orders, cross-objective targets, invalid blocker states, overlong input, disabled destinations and unauthorized fields. Changing a step does not accept an objective, add a grant, spend a credit or advance the queue.
- **Portability.** Tests cover a failed schema upgrade, old daily snapshots with Inbox history, late restore failure and retry, displaced backups, zero-based ordering and action ownership on import. Both preview and locked replacement protect steps and references from v1–v6 files. Full-size v5 and v6 exports and compact v6 records still upgrade. The 12 MiB and 12,500-record limits remain in effect.
- **Interaction.** Keyboard and draft checks cover explicit switch confirmation, focus after reorder, reference removal, inert markup, stale forms and a lost save response. Older Work and checkpoint drafts cannot overwrite a newly switched action after an automatic refresh.

## Review findings

The first frontend run passed 171 tests. Three new cases in `FlowDialog.test.tsx` reproduced two problems. An opportunity draft could pair its old start instructions with a different saved action after a background refresh. Both ordinary and advanced planning now keep the draft visible and block submission if the original action changes. A lost reply to **Add step** could also lead to a duplicate if another window had already made that step current. Refresh now checks the current action as well as the queue for a new matching step. All 13 Project Flow tests and the full frontend suite passed after the fixes.

Two additional tests reproduced a temporary smaller entry following the user to another action. A confirmed switch now clears the old entry and its fields. When another window switches actions during editing, the form keeps the draft for copying and prevents applying it to the new action. All 15 Project Flow tests, the full frontend suite, typecheck and build passed after this change. The Rust suite, formatting and Clippy also passed on review.

## Installed Windows result before the smaller entry fix

The default suite in `scripts/verify-native.ps1` passed on both the initial build and the rebuild with the draft fixes. The final run passed **95 checks** across 29 launches, with 29 WebView2 offline checks and 77 native dialog interactions. Each build used a separate identifier and disposable synthetic profile. Both installers exited successfully. The harness uninstalled each verification app and the installed executables were gone afterward. The normal installation and profile were left alone.

- A populated v7 database upgraded to v8 with a verified pre-migration backup. Exports before and after the upgrade matched byte for byte. Existing actions, Inbox history, checkpoints and the saved generation survived.
- Keyboard controls added, edited and reordered steps, recorded separate blockers and edited a plain-text reference. A stale reorder failed without changing the saved generation. Marking done and reopening left the current action in place. A narrow-window confirmation preceded the explicit switch.
- An offline restart retained the chosen step. A v6 file with complete Inbox history could not erase the queue. Complete v7 recovery in a second disposable profile preserved Work, Project Flow, rewards, frozen studies and the Chronicle. For both a corrupt and an empty primary database, the recovery export matched the original complete export byte for byte. The app left the damaged primaries untouched.
- The historical restore fixture was derived separately from the installed export. Its timestamp adjustment preserved all three steps and the reference.
- On the final build one automated step addition took 58.16 ms and confirming a switch took 22.94 ms. These single observations include automation and exclude human typing.
- The first launch took 2.35 seconds to reach Work on the initial build and 10.16 seconds on the final build. The other 28 launches of the final build took 448–605 ms. The cause of the first-launch variation is unknown.

This verification package used the application code at local commit `87b24f2` (tree `3b620cbf5088e5f1b11cff7dff4b8529ce6c03f3`). The installer SHA-256 was `6C231DD2064C0D5EE452E6F51C13CB7B4746F6A79C6859E630AD9DFA0A6165E6`. The installed executable SHA-256 was `D8B097A3AA8359ABD082F777F0241107D37BCC06C218D4050E051F93FA58ECFA`.

## Limits

Tests cover synthetic data. Offline controls apply to the isolated WebView2 target. They do not disable networking for Windows. No human productivity, screen-reader or physical power-loss study was performed. The full Rust suite includes restore stress cases. The optional extended Windows `-RestoreStress` run and four opt-in benchmarks were outside this run. The [Stage 4.5 report](STAGE_4_5_VERIFICATION.md) retains its earlier restore incident and limitations. This local run does not include hosted CI or a normal-profile upgrade.
