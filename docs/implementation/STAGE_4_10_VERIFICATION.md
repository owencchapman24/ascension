# Stage 4.10 verification

[Weekly Review](../specs/STAGE_4_10.md) began on the Stage 4.9 merge at `1568574`. All checks used synthetic data. The Windows x64 environment used Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44, Windows SDK 10.0.26100 and WebView2 159.0.4402.78.

## Initial automated checks

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript projects passed |
| `npm.cmd test` | 298 passed across 21 files, up from 280 across 18 files |
| `npm.cmd test -- WeeklyReviewDialog weeklyReview WeeklyReview` | All 18 passed in both `America/Los_Angeles` and `Pacific/Auckland` using process-local `TZ` settings |
| `npm.cmd run build` | Passed, 68 modules transformed |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 245 passed, four optional benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` | All 14 native verification modules passed |

The application source is at `96157fc`. Cargo ran with one build job and used file copies when incremental cache hard links were unavailable. Rust storage tests used temporary SQLite databases and disposable Windows junctions. The database, interchange format, dependencies and CI configuration are unchanged.

## Coverage and findings

- Eight calculation tests cover empty and sparse histories, local boundaries across a year change, cross-week corrections, paused and renamed routines, multiple weekly slots on one day, frozen targets after undo, late scheduled reports and current priority order.
- Six dialog tests cover direct week selection, navigation through gaps, daily totals, entry details, blocked actions, focus after paging, Monday rollover and a time zone change.
- Four Work integration tests check the keyboard launcher and Escape, the Quick capture shortcut, in-progress desktop operations, Work and World drafts, an active synthetic study and a refreshed workspace. The command mock records no extra calls when opening or navigating the review.
- The first full frontend run exposed a fixed count of Tab presses in the first-project test. The test now verifies the sequence of named buttons through **Create your first project**, including **Weekly review**.
- An initial regression test reproduced a stale local checkpoint date after changing time zones while today stayed the same. Refocusing now checks both the date and the device time zone. The test simulates the boundary without changing the Windows clock or system settings. Routine dates stay fixed.

## Initial installed Windows verification

Two isolated x64 builds each passed 162 checks with `scripts/verify-native.ps1 -RestoreStress`. The first run preceded the time zone fix. The final run used application code at `96157fc` and verification scripts at `e6b4521`.

The final run included 127 checks before the extended restore tests, 64 launches and 135 native file dialog interactions. On all 64 launches, WebView2 reached a loopback control online, blocked the same probe offline and reloaded the saved workspace unchanged. The installer hash matched the package report. Cleanup removed the isolated executable.

### Weekly Review

- The empty profile opened the review from Work with the keyboard. Both totals were zero and all three sections were empty. Escape returned focus to the launcher.
- The populated profile showed one checkpoint for an original and its correction. Navigating between the previous and current weeks preserved the original date and displayed only the corrected note.
- Routine activity showed three completions. One used the saved title of a scheduled routine. The weekly routine showed two of three against its original target. Expanding it showed both entries on the same day. At 660 × 850 the dialog fit without horizontal scrolling.
- The review listed all 18 active objectives in saved priority order, marked the selected objective and showed its current action. **Show 10 more** moved keyboard focus to the eleventh objective.
- A separate profile reproduced the review after recovery and restart. The driver compared saved records, selection and generation before opening and after closing the review, excluding time-dependent study presentation fields.

### Recovery

An independent SHA-256 comparison matched each pair of exports before and after the Inbox, Project Flow, routines and identity migrations. The complete 239,950-byte export matched the second profile round trip, recovered and reopened snapshots, corrupt and empty primary recoveries, final export and all 15 post-restart exports byte for byte.

All 17 restore attempts produced diagnostics. Twelve fresh profiles, one recovery restore and two repaired fixtures passed restart checks. Blocking the backup directory returned `backup_failed`. A deliberate SQLite abort returned `storage_error`. Both failures preserved the destination exactly. There were no unexpected failures.

### SHA-256 values for the final run

| Artifact | SHA-256 |
| --- | --- |
| Verification installer | `605E6D5F0CEF2C7874DA2E50DC5E8B237DAAE440ACA906DDB19AE894B0E54DEE` |
| Installed executable | `5A696ADFE4529920C5D87841C9BBC630D1FA15100456F716DC8B94577F4C4B47` |
| Complete export | `8E01847C05C4A5B7360D60EFAB373E2B94A6D9552BE85956443CA9D90536E1C9` |
| Installed verification report | `6A9BFB6E639109AF28AB665406AD4D029866F2A580CDE4D829C522E245DDEF10` |
| Restore stress report | `7F77605476A1EA4167F046816BF41AA43BDC5EFC22EEA65B2C6B58414D81EBF7` |

## Pre-PR review

The correction chain follows save order, which can differ from timestamp order after a clock adjustment. A regression test reproduced a case where an intermediate correction dated in the future hid a subsequent correction saved with the correct date. The review now follows the entire chain and displays the last correction applicable through today. The original day still receives exactly one count.

A full run in UTC also exposed a timing dependency in the export test. The launcher can appear before the background recovery check completes. The integration tests now wait for the initial recovery status before assigning the next command response. The assertions still check the exact command sequence.

On `e3b64ae`, both TypeScript projects, the production build, all 14 native script syntax checks and all 299 frontend tests across 21 files passed. All 19 Weekly Review tests also passed in both `America/Los_Angeles` and `Pacific/Auckland`. The hashes above identify the second installed run before this review.

## Limits

Verification used one Windows environment with isolated synthetic profiles. Offline controls apply to WebView2. The time zone tests used simulated changes and separate frontend processes. No system time zone change, screen reader assessment, physical power loss test or real study took place. The normal application and profile were left untouched.
