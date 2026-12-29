# Stage 4.7 verification

The starting point was the Stage 4.6C merge at `71ad3dc`. Verification used synthetic records on Windows x64 with the local Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44, Windows SDK 10.0.26100 and WebView2 159.0.4402.78 toolchains. There is no dependency, workflow or release change.

## Automated checks

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript projects passed |
| `npm.cmd test` | 209 passed across 14 files |
| `npm.cmd run build` | Passed, 55 modules transformed |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 237 passed, four optional benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` | All 11 native test modules passed |

Cargo used one build job. Windows recovery tests used temporary databases and junctions. All temporary installation directories and profiles were isolated from the normal application.

## Specific coverage

- Calendar tests cover a week spanning January 1, Sunday to Monday rollover, leap day, daylight-saving boundaries, multiple reports in a day, pause and resume, one outstanding item after a gap, changing weekdays and target edits after undo. Tests use controlled date inputs without changing the system clock.
- The UI and client tests exercise saving without a project, keyboard navigation and focus, empty days, invalid targets, unsaved edits, stale drafts, paging, uncertain writes, repeated clicks, pause and resume, history snapshots and import counts.
- Two SQLite writers requested the same slot from the same generation. One succeeded and one returned a conflict. An old request failed after restart. Undo, restore and logging again reused the original occurrence ID. Comparing the rest of the record set preserved Work, progress, studies and World.
- Migration and import tests cover original v8 backup identity, rollback of a failed migration, shared record and byte caps, malformed and duplicate records, targeted updates and late transaction failure. Versions 1–7 cannot replace a saved routine at preview or under the replacement lock.

## Issues corrected in review

1. When the date changed without a focus or visibility event, a reload could reuse the previous date. A test jumped into the following week, reloaded, then advanced another day during an edit. It reproduced a stale count. Both reload paths now read the calendar again and reset the midnight timer. The test confirms the revised date reaches the next save and preserves the draft.
2. The importer allowed two completed weekly slots with decreasing report dates. This would make **Undo last** act on an earlier activity. The regression first reproduced the acceptance, then passed after validation required completed dates to stay in order. Equal dates are valid. An undone slot can still carry an earlier date.

## Installed Windows checks

The first `scripts/verify-native.ps1 -RestoreStress` run began before the two review fixes. It exercised the routine UI and completed nine fresh-profile restores with exact restart comparisons. On the tenth profile, the driver timed out waiting for the native import dialog. The recorded destination was unchanged, confirmation had never started and there was no restore diagnostic for that attempt. The run failed. The cause of the missing dialog was not established.

The driver now waits for a stable button position across animation frames and verifies that the center point hits the enabled button before dispatching a single press and release. The driver never automatically retries a click or restore. The second run used a fresh identifier and application source `e67fb63`. It also exercised stale local dates and reverse-ordered weekly entries in the installed app.

That second run passed the routine checks, then stopped on a different comparison after restoring the daily snapshot. The complete export, re-export in a second profile and snapshot recovery file were byte-identical. The WebView2 probe reached the loopback server online and blocked it offline, but the full workspace responses differed across reload. The failure occurred within 0.34 seconds of the point when a synthetic assignment's condition becomes visible, 60 seconds before its cue. The database and its write-ahead log had last changed before the successful recovery export. This timing is consistent with a change in presentation. The probe did not capture a field-level difference.

The harness now uses the existing uniform time shift for the synthetic study history before the extended World, daily and routine exercises. The live cue tests and original upgrade fixture retain their dates. The helper checks the shift for every study timestamp, preserves all relative timing, and verifies that reversing the shift yields the original records, including all assignments and allocations. An independent check of all 48 synthetic study timestamps recovered the original record set exactly. The offline probe still compares complete workspace responses.

### Final installed run

The x64 NSIS package built from application source `e67fb63` passed **144 installed checks**, including 109 before extended stress. The harness at `b3448b4` recorded 62 launches reaching Work, 132 native file dialog interactions and 62 offline checks. In each offline check WebView2 reached a test endpoint on loopback while online, failed to reach it offline, then reloaded Work with the same saved state. The harness uninstalled the verification package and its executable was gone afterward.

- Keyboard interaction covered creating a routine, skipping, reopening, marking done and editing the name. That sequence kept one occurrence ID and the original name in History. Closing returned focus to **Routines**.
- Undoing the first weekly activity preserved its slot. Editing the target from three to one and logging twice on the same day showed two of three for this week and a target of one for next week. Pause and resume kept the count. The 660 × 850 window had no horizontal overflow in the dialog or page.
- A stale generation and a stale local date both produced conflicts. Preview rejected a v8 export with reversed weekly dates and a v7 file that would have erased routines. All four attempts left saved records unchanged.
- The pre-upgrade and post-upgrade exports matched byte for byte for both Project Flow and routines. The v8 database backup retained its generation and passed SQLite integrity and foreign key checks. The complete v8 JSON file contained two definitions and three occurrences. Recovery exports from corrupt and zero-byte primary databases each matched all 239,604 bytes.
- One synthetic UI creation took 47.48 ms and one weekly log took 37.63 ms. Both timings include automation and polling.

### Restore stress

All 17 confirmed restores produced one diagnostic each. Twelve fresh-profile restores, one recovery restore and two restores after explicit fixture repair succeeded. Each of the 15 successes passed SQLite integrity checks and an exact comparison of the full exported record set after restart. A blocked backup directory and an injected SQLite abort produced the two expected rejections. Each preserved its exact destination. The completed run had zero unexpected failures.

### SHA-256 values for the completed run

| Artifact | SHA-256 |
| --- | --- |
| Verification installer | `03C54AE5CA1742076EB0E8B051A56AEA761B4C0332AE02F1A6A8697C8E332692` |
| Installed executable | `3A8B0397AA9B04CDF84DB489A0956E40D08AB844A924B05D758AFCB4CE2F6A59` |
| Complete synthetic export | `C9522445032B0821584F4E08ACBCFBEC3C6D75D2ECA36392459A79455F88C32D` |

## Pre-PR keyboard review

Three focus assertions failed when a save response was lost, a stale draft was refreshed or a reload finished in History. The dialog now focuses the refresh control after an uncertain save, the retained name field after refreshing and **Current** when reloading in History. Tests also exercise Enter to refresh and Escape to protect the draft or return to Work.

After the focus fix, all 12 routine dialog tests and the full 210-test frontend suite passed. Type checking and the 55-module production build passed again. The installed package hashes above identify the earlier build.

## Limits

Synthetic tests cover data and interaction behavior. They do not measure habit formation, human productivity, screen-reader use or physical power loss. The offline checks apply to WebView2. An isolated stress run cannot rule out every intermittent restore failure. The earlier [Stage 4.5 investigation](STAGE_4_5_VERIFICATION.md) still applies. No real studies, normal installation changes, hosted CI or publication were involved.
