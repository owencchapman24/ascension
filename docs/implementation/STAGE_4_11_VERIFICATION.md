# Stage 4.11 verification

[Daily-use Readiness](../specs/STAGE_4_11.md) started from the Stage 4.10 merge at `d277cce`. The Windows x64 environment used Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44, Windows SDK 10.0.26100 and WebView2 159.0.4402.78. All workspaces and records were synthetic.

## Local checks

| Command | Observed result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript projects passed |
| `npm.cmd run build` | Production build passed with 69 modules |
| `npm.cmd test` | 302 passed across 21 files |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 247 passed, four optional benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` on the native verification scripts | All 15 modules passed |

Cargo used a single build job. Storage tests used temporary SQLite files and disposable Windows junctions. The application version matched across Cargo, Tauri, npm and the npm lockfile. The verification script rejected a mismatched product name and a mismatched version when checked against an earlier test package. The previous-run helper rejected an invalid run ID.

## Workflow audit

| Workflow | Finding and change | Check |
| --- | --- | --- |
| Open and resume Work | Earlier builds were hard to distinguish when opening storage failed. Show the version in the header, wrap long titles and outline a keyboard-focused saved action. | The load failure test finds the package version and can still retry. |
| Verify recovery | A failed inventory read could leave an earlier success on screen. A late retry could hide a newer warning. | Simulated a failed status read, duplicate retry prevention and a new workspace arriving before a pending response. Preview and export stay available. |
| Compare saved work with a daily point | A recovery copy may predate later edits that day. | Both recovery buttons describe the difference and identify **Export records** as the current copy. |
| Review replacement | Focusing **Cancel import** could scroll the removal warning out of view above the counts. | Moved the warning beside the decision and verified its accessible description on both buttons. Cancel retains initial focus. |
| Return to an earlier point | The earlier record set and subsequent edits must both survive. | A damaged newer daily file left an earlier valid point available. Restoring an export in another profile and reopening both reproduced the two distinct exports exactly. |

The first full UI run passed 300 of 301 tests. A background refresh test dispatched two focus events before it could reliably observe the subscription. It now flushes the initial render, checks that all three reads occurred and verifies the newer selection both before and after the delayed response. The full rerun and a separate UTC run each passed all 301 tests.

During review, a regression test reproduced a retry showing three cached recovery copies while verification was still running. The panel now hides the count and date until the check finishes. The test confirms that a final warning can still show the one copy that passed verification. All 302 tests passed in UTC after this change.

## Windows verification procedure

The candidate application source is `df3e314`, including the recovery retry fix. No Rust application code, database migrations, exchange contracts, permissions, dependency versions or Actions workflows changed.

For a build with a retained earlier synthetic stress run, set `$previousRunId` to its 32 hexadecimal digits. The verification script creates another product and a fresh isolated profile. The standard package command builds without installing.

```powershell
$env:CARGO_BUILD_JOBS = '1'
& .\scripts\verify-native.ps1 -RestoreStress -PreviousRunId $previousRunId
npm.cmd run tauri -- build -- --locked --offline
```

The earlier profile came from the final Stage 4.10 pre-PR run. The earlier NSIS file's product metadata reported `0.1.0`. Its SHA-256 matched the retained package report. The input consisted of the closed database, WAL, shared memory file, one verified daily copy and two pre-restore exports. Only copies of those files went into the new profile.

| Earlier synthetic artifact | SHA-256 |
| --- | --- |
| Stage 4.10 verification installer | `9EB544AF10AFBB4926210946BD63B1A0E547DCA6CFA80C025450CE5184E0DBD3` |
| Complete export, 239,284 bytes | `16E467E7164E670B3051B347AEA2EA05C41B14D123B33F96F1E5A17D42D56782` |

### Issues encountered

The first installed run matched the earlier export on open. After restart, the Windows helper failed to find a unique enabled filename field when it first enumerated the Save dialog. It stopped before confirmation and the test package was removed. The helper now waits for the controls on the same dialog within the existing deadline. It still rejects ambiguity, validates the owning process and checks the destination before confirming. Simulated checks covered a delayed field, duplicate fields, timeout and cancellation.

The first standard build compiled the application. Windows returned error 623 when launching `makensis.exe` in the sandbox. The same locked offline command was retried outside the sandbox.

The sandbox also blocked two tests from creating temporary Windows directory junctions during the review rerun. Both passed as part of the full offline Rust suite outside the sandbox. The installer and isolated verification results below come from the rebuilt candidate after the recovery retry fix.

## Standard candidate

The locked offline build produced the x64 NSIS installer. Windows reported product `Ascension`, version `0.2.0` and Authenticode status `NotSigned` for both files. The installer copy prepared for local review matched the build output. Neither the standard installer nor the standard application was run.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `Ascension_0.2.0_x64-setup.exe` | 3,143,396 | `6E2620D226C312A3F59A7781073D4324B9088BFFB2D92082EAFF9AA959DA0012` |
| `ascension.exe` | 9,665,536 | `F867E322D4F510082366E7E62F1C051969A3543C875F90C0A8D82F9B91AE1758` |

## Isolated installed run

The fresh verification package opened a copy of the previous build’s synthetic profile, exported, closed, reopened and exported again. Both exports matched the previous 239,284-byte export. The three original recovery files retained their names and bytes. No migration backup was created.

At a 640 × 600 WebView viewport with root text enlarged to 150%, the installed version agreed with the native version and npm manifest. The saved action, stop condition and resumption note were readable. The simulated backup failure left the recovery controls available. Work, the recovery panel and Quick capture fit without horizontal scrolling. Tab reached Quick capture, Enter focused its labeled input and Escape returned visible focus to the launcher. The workspace was unchanged. The three corresponding screenshots were reviewed locally.

The complete run passed 166 installed checks, including 131 before the extended restore scenarios. There were 66 launches reaching Work and 137 native file dialog interactions. Each of the 66 WebView2 checks reached a loopback control online, blocked it offline and reloaded the same workspace. The installer hash matched the package report. Cleanup removed the test executable.

An independent comparison matched each export pair across the Inbox, Project Flow, routines and identity migrations. For the new 239,281-byte synthetic workspace, six exports matched exactly across a second profile, snapshot recovery and restart, corrupt and empty primary recovery and the final reopened workspace.

All 17 extended restore attempts had diagnostics. Twelve fresh profiles, one recovery restore and two repaired fixtures passed restart checks, each with a byte-identical complete export. Blocking the backup destination returned `backup_failed`. A deliberate SQLite abort returned `storage_error`. Both preserved the original destination. There were zero unexpected failures in the completed run.

| Isolated artifact | SHA-256 |
| --- | --- |
| Verification installer, 3,143,840 bytes | `C430BAF13B658C6FA1BC633B2076D2690F5F2D3E57F5D42B301CE231BE403BAC` |
| Installed executable | `745E8E78C6B5D27EE9579A971B6DA961D1BAFAB684E61073DE9F737FB83035A0` |
| Complete export | `C031ED0A28C0CD716BFAD4079E7FA0E182D53F51B27067B2D12CB72EFA0A915B` |
| Native verification report | `99E53545A750259CC017A0A83A00911587EF4B355944E73C96119E31FB8F2D79` |
| Restore stress report | `7721E39DAB0F7512EDFFC8C87C6F51B32A5C15E3568A70CF2F7E2046401A3C2F` |

## Limits and decision

The candidate passed local engineering checks on one Windows machine. Tests exercised data compatibility in an isolated installation. They did not exercise an in-place upgrade or downgrade of the standard installer. Offline controls applied to WebView2. Text enlargement was simulated in the WebView. System-wide DPI changes, screen reader use, physical power loss and everyday use with real records remain untested.

The normal installation and profile were untouched. No real study, personal trial or publication took place. Review the [private trial guide](DAILY_USE_TRIAL.md) before deciding whether to use the candidate.
