# Stage 4.6A verification

Tested locally on Windows x64 from the PR #6 baseline `13a2884`. All test records are synthetic. Existing dependencies, lockfiles, the GitHub Actions workflow and migrations 001–006 are unchanged. Builds used Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, the Visual C++ 14.44 toolset, Windows SDK 10.0.26100.0 and WebView2 159.0.4402.78. Build tools were staged under ignored local directories. No machine-wide toolchain installation was required.

## Automated checks

| Check | Outcome |
| --- | --- |
| `npm.cmd ci --cache .npm --no-audit --no-fund` | Installed from the existing lockfile |
| `npm.cmd run typecheck` | Passed both TypeScript projects |
| `npm.cmd test` | 160 passed in nine files after review |
| `npm.cmd run build` | Passed, 44 modules transformed |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 207 passed, four existing opt-in performance benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |

Cargo used one build job. The first restricted run could not create junctions for two Windows tests. Both passed individually and during the complete rerun outside the sandbox. No test was disabled. Frontend keyboard coverage was updated to account for the new controls before project creation.

The initial run passed 158 frontend tests. During review, two new tests and an extended promotion test reproduced three problems. A refreshed editor could overwrite a competing link, a restore could change the saved text without changing the revision, and returning to an unconfirmed promotion could leave keyboard focus outside the dialog. After the fixes, all three cases passed along with the full frontend suite, typecheck and build. The installed package hashes below refer to the initial validation before those frontend fixes.

## What the checks establish

- An empty workspace accepts a single line without a project. Keyboard focus, cancel and discard, failed saves, stale drafts, and lost-response retry are covered. Search includes original text and records beyond the first page.
- Real temporary SQLite files exercise concurrent identical requests, competing promotions, stale and unchanged edits, explicit unlink, archived destinations, exact replay after edits, process reopen and portable restore. A forced receipt insert failure rolls back the capture or the entire new objective and its authority records.
- A promoted objective uses the same draft criterion and initial allocation as ordinary creation. Tests compare existing focus, saved actions, notes, progress, locked slots, studies and World. No capture operation issues a grant.
- Migration, recovery and restore tests cover failed DDL and late restore rollback, v1–v5 protection, correctly versioned older daily snapshots, malformed and dangling records, capacity at 12 MiB and 12,500 records, and complete replacement with a displaced backup. The Rust restore stress fixture now includes a promoted capture.

## Installed Windows checks

The default suite in `scripts/verify-native.ps1` passed **86 checks** across 27 launches with WebView2 offline checks and 74 native dialog interactions. The NSIS build used a unique application identifier and a disposable directory under ignored test artifacts. The installer exited successfully. The harness uninstalled the test app and the installed executable was gone afterward. The normal app and its profile were left alone.

- A populated database upgraded from v6 to v7 with a readable backup and unchanged records. A fresh profile accepted a keyboard capture without a project, even when the automatic backup failed.
- The installed app preserved drafts on stale edits, recovered saved captures after restart, kept the original text searchable and preserved focus across linking and promotion. Repeating either creation request after restart returned the same record. A v5 import could not remove existing captures.
- A complete restore into a fresh profile preserved the inbox and earlier histories. Recovery exports succeeded with both corrupt and empty disposable primaries. The separate optional `-RestoreStress` installed run was not exercised.
- In one synthetic run the two save checks took 115 and 122 ms, search took 13 ms, and promotion took 35 ms. These timings include the automation and exclude human typing. They are individual observations.

The first two runs exposed a Windows automation issue. Setting visible filename text did not reliably change the shell's selected destination. Each run saved a synthetic export under its default name in Documents. Both files were matched to their test databases by record IDs and moved back into the corresponding test artifacts after a hash check. The control rejected an explicit focus request on the third run. The helper now types into the verified filename control and reads back the exact path before confirming. A fourth run timed out on graceful close. The harness now identifies the Work window by its owned process, executable path and window title.

The fifth run used the same package with a fresh profile and the corrected harness. The verification installer SHA-256 was `AD2347ED46D68A8C331FD6B6DD6C2146AC74F83656B43E686851CEE94E200CFC`. The installed executable SHA-256 was `C3DA52E14F29F12ADEFA02674EA38ACD5F2031D4BB963208C9EC3D1B35CBBBEE`.

## Limits

Offline checks apply to the installed WebView2 target. They do not disable networking across Windows. The suite does not establish human productivity benefits, screen-reader usability, physical power-loss resilience or a failure rate. The unexplained Stage 4.5 restore incident remains recorded in the [prior verification report](STAGE_4_5_VERIFICATION.md). This work makes no claim to have resolved that incident. Hosted PR jobs, signing and release are outside this local verification.
