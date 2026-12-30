# ADR-0015 — Windows candidate identity and recovery

**Status** Accepted for [Stage 4.11](../specs/STAGE_4_11.md)

## Context

Several earlier builds displayed the same development package version, `0.1.0`, across different database and export formats. A version number alone cannot tell someone whether an older copy of Ascension can open a workspace. The current daily snapshot can also predate edits made on the same day.

## Decision

Use `0.2.0` as the Windows package version. Identify the local candidate by its source commit and installer SHA-256. Show the package version in the header independently of the workspace read. Test the versions in npm, its lockfile, Tauri and Cargo together. The installed harness checks both the unique verification product name and the version before executing the installer and the installed program.

The standard build retains the normal identifier. Run the application only with the verification package’s distinct identifier and data directory. For a compatibility check, accept a previous synthetic verification run ID and copy its closed SQLite files, including any sidecars, and recovery points to a new disposable profile. Require an exact complete export on both launches. Do not modify the previous installation or its data.

Keep database v10 and export v9. A return to an earlier point uses a compatible export in a separate profile. Keep the newer workspace intact. Recovery status is separate from whether a save succeeded. The UI must discard stale status replies and explain the scope of daily recovery before replacement.

## Consequences

The checks exercise a packaged application with an isolated identity. They cannot demonstrate an in-place installer upgrade, an in-place application downgrade or the usability of a real person's daily workflow. A normal upgrade and any distribution remain separate decisions. See [release and recovery](../implementation/RELEASE_AND_RECOVERY.md).
