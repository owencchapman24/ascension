# Development releases, upgrades, and recovery

## Windows 0.2.0 candidate

Stage 4.11 keeps the Stage 4.10 database at v10, full interchange at v9 and the standard application identifier unchanged. No migration or conversion is required from Stage 4.10. Older builds marked `0.1.0` may use earlier formats. Check the prior build identity and keep a compatible complete export before deciding to upgrade. Evidence, studies, spending and reward rules are unchanged.

The [candidate notes and trial guide](DAILY_USE_TRIAL.md) cover preparation and a first week of use. The [verification report](STAGE_4_11_VERIFICATION.md) identifies the files and test scope. The standard installer is unsigned and local. Installed checks use a separate test identity.

## Earlier upgrades

Stage 4.8 moves database v9 to v10. Before a normal upgrade, preserve a complete private v8 export. Migration creates an empty steward table. Previous v9 daily snapshots export as v8 JSON. Once a steward has been saved, versions 1–8 cannot replace the workspace. Use **Export records** after personalizing to keep a current v9 copy. A complete v9 replacement with zero stewards removes an existing one after confirmation and backup. Review the **Stewards** counts and keep names and titles private. Journal entries follow the restored chapter and its original ending.

Stage 4.7 moves database v8 to v9. Before a normal upgrade, preserve a private complete v7 export. Migration adds two empty routine tables. Old database v8 daily snapshots export as v7 and cannot replace a workspace with even one routine. A daily recovery point may predate the upgrade. Use **Export records** for a fresh v8 copy after important entries. Review routine and occurrence counts before replacement. Missing records in a confirmed v8 replacement will be removed after backup.

Stage 4.6B upgrades database v7 to v8 without changing existing saved actions. Before any normal upgrade, keep a private complete v6 export. Older v7 database snapshots still export as v6 JSON. They cannot replace a workspace containing steps, current status records or references. The daily recovery point can predate an upgrade or today's edits. Use **Export records** for a fresh v7 copy after planning important work. A complete v7 restore can remove absent steps and references after confirmation. Review both counts and keep the displaced backup private.

Stage 4.6A moves the working database from v6 to v7. Keep a private complete export before upgrading. Existing v6 daily snapshots stay on disk and export as v5. Those files lack an inbox, so their replacement preview is blocked once there are captures. Use an empty isolated profile to inspect such an older copy. New daily points and pre-restore copies include captures, original wording, linked objectives and replay receipts. Export a fresh v6 JSON file after saving important work, especially if today's daily point predates the upgrade.

## Release and recovery procedure

The development package advanced from `0.1.0` to `0.2.0` for this candidate. Stage numbers describe product scope. For future reviewed releases, increment the development minor version for schema changes or material features and the patch version for compatible fixes. Keep `package.json`, the npm lockfile, Cargo manifest and lockfile, Tauri configuration and installer checks consistent. Record the source commit and package hashes.

Before an owner-authorized upgrade of a normal profile, export the current complete records to a private off-device location, retain the prior installer/source identity, and confirm recovery can read that export. Close the app before installing. Check migration support, available storage, and release notes. Use coherent snapshots or complete exports; SQLite can retain committed WAL data even after a process exits, so moving only its main file can separate it from required journal data. Stage 4.5 testing uses unique application identifiers and disposable repository-local profiles; it does not upgrade the normal installation.

Release notes must identify supported database/interchange versions, migration direction, recovered history, changed authority or protocol definitions (if any), verification evidence, and known limitations. This unsigned Windows installer can show an operating-system warning and requires preinstalled Microsoft Edge WebView2. There is no updater or automatic release installation.

Database migration is forward-only. An older app rejects a newer schema; replacing its executable does not downgrade its data. To return to an earlier app, preserve the newer profile and use a separately isolated profile with a compatible earlier export or pre-migration backup. Work created after that recovery point is not represented in it. Never silently discard newer history or reuse lost reward entitlements through a downgrade.

The recovery panel lists the latest verified automatic snapshot date. Preview is read-only; **Replace local records** requires explicit confirmation and saves displaced readable state first. When the primary cannot open, **Export recovery copy** still exports the latest supported, validated automatic snapshot through a native Save dialog, without replacing the corrupt primary. An existing empty or uninitialized primary also fails visibly instead of silently becoming a new workspace. The error and recovery controls remain available after export. Preserve the entire failed profile, including any WAL/SHM files, for diagnosis; then import the complete recovery JSON in an explicitly chosen fresh private installation/profile. If no verified automatic snapshot is available, use a prior complete portable export. Do not rename/delete a normal profile casually. A future support/release procedure must identify the exact intended profile before any manual change.

Daily snapshots use the private backup directory. Retention is bounded only for verified subsystem-owned daily snapshots: newest seven dates plus newest point in each of three newest represented months. Migration, pre-restore, unknown, and unverified files are kept. A daily point reflects the first successful changed-data protection that day, not necessarily the day's last edit. Export records when a more recent or off-device point is needed. Backup contents may contain private work/evidence; never attach them to public issues.

Archiving and hiding are organizational, and corrections are append-only factual amendments. Neither is erasure. Full user-requested erasure requires a separately reviewed namespace-reset/tombstone policy so deletion cannot silently reopen reward budgets or break references. No reset shortcut is provided here.

## Separate CI proposal

No workflow is added in Stage 4.5. A separately authorized PR can use ordinary `pull_request` triggers, read-only contents permission, no secrets, no release/write permission, and no privileged `pull_request_target` execution. It should run pinned npm install/tests/typecheck/build, Rust formatting/tests/strict Clippy, and explicit concurrency cancellation. Review cache poisoning/fork boundaries, a bounded one-job Rust build, artifact contents and short retention, runner minutes/storage costs, and Windows packaging scope before enabling it. Never upload profiles, work exports, or recovery databases as CI artifacts.
