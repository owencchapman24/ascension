# Stage 4.6C verification

Context Handoff started from PR #8 at `8e2b06e`. Checks used synthetic records on Windows x64 with Node 22.23.3, npm 10.9.9, Rust 1.99.1 MSVC, Visual C++ 14.44, Windows SDK 10.0.26100 and WebView2 159.0.4402.78. The feature changes no Rust source, migration, Tauri capability, lockfile or CI workflow.

## Local checks

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript projects passed |
| `npm.cmd test` | 193 tests passed across 12 files |
| `npm.cmd run build` | Production build passed with 51 modules |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | Passed |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -- --test-threads=1` | 219 passed, four opt-in benchmarks ignored |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline --all-targets -- -D warnings` | Passed |
| `node --check` | All ten native test modules passed |

Cargo used one build job. Windows tests had permission to create temporary junctions.

## Handoff tests

- Five formatter tests check scope, default exclusions, correction chains and ordering, invalid selections, line breaks and Unicode limits. The first multiline case caught a missing indent after a lone LF. The formatter now indents every line.
- Twelve dialog tests cover launching from Work, keyboard focus, double-click protection, selecting and editing optional details, exact copy contents, failed writes and retry, draft protection, long input, more than ten references and changes during review. They check that there is no clipboard read or Work mutation.
- A reference replaced between preview and copy invalidated the preview even with the same generation and record metadata. A background focus change prevented copying the old selection. Failed workspace reads left constraints available for retry.
- During review the copy control moved away from the preview control to reduce accidental double-clicks. The keyboard test waits for focus to reach the read-only preview, then verifies that Tab moves to **Edit selection**. A separate repeated-click test verifies zero clipboard writes.

## Installed Windows result

The default `scripts/verify-native.ps1` run against application code `ca318d4` passed **99 checks** across 29 launches with 29 WebView2 offline checks and 77 native dialog interactions. The x64 NSIS package used a unique application identifier and disposable synthetic profiles. The harness uninstalled the package and the test executable was gone afterward. The normal installation and profile were untouched.

- The initial preview matched the focused objective title, saved action and stop condition exactly. The corrected checkpoint was available and the superseded one was absent.
- The second preview contained the chosen checkpoint, two indented lines of constraints and one selected plain-text reference. At a window size of 660 × 850 the dialog and page had no horizontal overflow. Neither preview triggered a write.
- WebView2 exposed `navigator.clipboard.writeText`. A simulated denial selected the entire preview and displayed the Ctrl+C fallback. A retry sent the identical text to the isolated clipboard stub.
- Closing restored keyboard focus to the launcher. Reopening started with empty choices. The workspace records and generation were unchanged.
- Exports before and after migration were byte-identical. Recovery exports for both empty and corrupt primaries matched the complete export of 236,973 bytes exactly.

The verification installer SHA-256 was `0E70AA2A79D848F02A70F268B9274DD526D54B7EF714DD769A7BE01FDDB4DC0A`. The installed executable SHA-256 was `DD452A2CD7DA398EEFB6E9AD41F60438B7DBB610B0FA710C73FC89F06BE14AD1`.

## Limits

The renderer tests use a clipboard stub to avoid reading or overwriting a person's clipboard. They verify the exact string passed to the write method, failure handling and retry. They cannot establish OS clipboard policy, history behavior or successful pasting into a third-party tool. No destination service, real study, normal profile upgrade, extended Windows `-RestoreStress` run, hosted CI or screen-reader study was involved.
