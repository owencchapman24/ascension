# Stage 4.8 verification

Work began on the Stage 4.7 merge at `b0eb83f`. The local Windows x64 toolchain used Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44 and Windows SDK 10.0.26100. Tests used synthetic records and isolated profiles. The application source is at `cfe8180`. No changes to dependencies, workflows or release configuration were needed.

## Automated checks

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript projects passed |
| `npm.cmd test` | 231 tests passed across 16 files |
| `npm.cmd run build` | Passed, 63 modules transformed |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 244 passed, four optional benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` | All 12 native verification modules passed |

Cargo used one build job. Where the filesystem prevented hard links, the incremental cache copied files instead. The Windows storage tests exercised disposable SQLite databases and junctions.

## What the tests cover

- Before entering the chapter, a keyboard edit can save the steward and return to an unsaved Work draft. Tests cover focus return, discard, refresh after a conflict or lost reply, duplicate submissions, Unicode limits and a study that starts while the editor is open.
- The journal derives distinct entries at one, three and six funded sites and for each possible original ending. Tests cover no chapter, partial reservations, repeated visits, reconfiguration and the later sandbox.
- Progress tests cover fictional rewards hidden by default, opted-in feedback, withheld World links during active studies, retained credits, corrected history, missing ledger support and retry after an uncertain response. The cost tests include reusable capacity, shortfalls, full funding and a blueprint that was already affordable.
- Rust checks targeted writes, unchanged saves, shared limits, malformed input, UUID collisions, history preservation, E00/E01, failed migration, rollback after a failed replacement and current and legacy recovery snapshots. Earlier formats cannot remove a saved steward at preview or under the replacement lock.

## Issues caught during development

The discovery module and the settlement component initially had the same filename stem on Windows. Giving the discovery module its own name fixed resolution. At the Rust boundary a positional array could deserialize as a record and an object could stand in for a string choice. The parser now requires named objects and literal string choices. Regression fixtures include `"identity":[null]`. Two UI test assertions were corrected to use the full accessible name of the Work save button and to wait for React to restore interaction after a study blocks editing.

## Installed Windows checks

The x64 NSIS package passed **155 installed checks** in one run of `scripts/verify-native.ps1 -RestoreStress` using the harness at `31e9e92`. This included 120 checks before extended restore stress, 64 launches reaching Work, 135 native file dialog interactions and 64 offline checks. On every launch, WebView2 reached the loopback control while online, blocked the same probe offline and reloaded the saved workspace unchanged. The harness uninstalled the temporary package and the verification executable was gone afterward.

- The editor and journal both fit a 660 × 850 window without horizontal scrolling. Keyboard choices saved a synthetic name and title with a fox emblem, bridge crest and clay palette. One timed UI save took 117.05 ms including automation and polling. A preview and a stale write left the workspace unchanged.
- The journal showed both residents before entry. A reservation by itself yielded no discovery. Entries followed permanent funded capacity through reconfiguration, undo and sandbox exploration. The driver checked the Chronicle keepsake for all three routes and compared the four Beacon Mesh journal IDs across restart and recovery in another profile.
- A committed four-credit grant made a partially reserved Foundry affordable. Visiting the queue left 12 BC issued, four spent, four reserved and four available. Work also exercised factual-only confirmation, opt-in detail, returning focus, and retained credit on reacceptance. Active synthetic E00 and E01 blocked direct steward changes.
- Migration preserved the generation and the verified pre-upgrade v9 database passed SQLite integrity and foreign key checks. A separate comparison matched the pre- and post-migration exports byte for byte for Inbox, Project Flow, routines and identity. A v8 import without identity was refused after saving a steward.
- Comparing the complete v9 export with the pre-edit export found only the new steward. The six sites, Beacon Mesh ending, 17 ledger entries, two routine definitions and three occurrences were preserved. The second profile, recovered and reopened snapshots, corrupt-primary recovery, empty-primary recovery and final export each matched the original 239,950 bytes.

### Restore stress

All 17 confirmed attempts produced diagnostics. Twelve fresh profiles, one recovery restore and two explicitly repaired fixtures passed SQLite checks and exact restart comparisons. A blocked backup directory returned `backup_failed`. An injected SQLite abort returned `storage_error`. Both preserved the exact destination. There were zero unexpected failures.

A separate comparison of all 15 reopened JSON files matched every field of the stress input. The input was compact JSON. Each formatted re-export also matched the complete synthetic export byte for byte.

### SHA-256 values

| Artifact | SHA-256 |
| --- | --- |
| Verification installer | `CE83BA432C6511935E1A5BFE6CBB1A44439F7D07B3554AFAAB6D217D17ED1E93` |
| Installed executable | `E6B45D941643DAAC67D4D8DDD069CD8B90828429625A1F0B5B61CBE9EBF966C9` |
| Complete synthetic export | `507407B345C9899007615F034A022BA5AC05CF20267D02483F895416EF8BB2BA` |

## Pre-PR review

Three cases needed corrections after the original installed run.

- With two pending reviews, accepting the newest could move its receipt below an older claim. The receipt now follows the exact review identified by the saved acceptance. The player can inspect the remaining pending review separately. Tests cover both the first response and a retry after a lost response.
- Refreshing a steward after a conflict could change the focused objective and discard an unsaved evidence or opportunity draft. While a Work draft is open, the editor keeps the entered text and explains how to return to Work before reloading. An integration test checks the evidence draft after closing the steward editor.
- Import validation now checks the steward UUID against historical World identities. A regression test uses a canceled blueprint whose ID remains only in the command history. Preview rejects the collision and preserves the saved workspace.

On application source `de4ce8e`, both TypeScript projects, the production build, all 234 frontend tests, Rust formatting, 245 Rust tests and strict Clippy passed. Four optional Rust benchmarks were ignored. All 12 verification modules passed syntax checks. The package hashes and installed results above identify the original build at `cfe8180`.

## Limits

The checks cover synthetic data on one Windows environment. They do not measure productivity, screen-reader use or resilience to physical power loss. Offline controls apply to WebView2. This run cannot exclude intermittent issues beyond the tested scenarios. See the [Stage 4.5 recovery investigation](STAGE_4_5_VERIFICATION.md). No real studies, normal-profile upgrades, hosted CI or publication were involved.
