# Ascension record and command contract

## Stage 4.8 steward

Migration 010 adds a single optional row in `stewards` to database **v10**. The workspace and complete export **v9** require `identity`. Before the first save its value is `{"steward":null}`. A populated example uses synthetic data.

```json
{
  "steward": {
    "id": "00000000-0000-4000-8000-000000000088",
    "revision": 1,
    "created_at": "2026-01-12T14:00:00.000Z",
    "updated_at": "2026-01-12T14:00:00.000Z",
    "name": "Rowan",
    "title": "",
    "emblem": "heron",
    "crest": "beacon",
    "palette": "tide"
  }
}
```

- `save_steward` takes an input object with `expected_generation`, `name`, `title`, `emblem`, `crest` and `palette`. It returns the committed workspace. Each label accepts zero to 48 Unicode scalar values on one line. Control characters and Unicode line and paragraph separators are invalid.
- Choices are strings. Emblems are `heron`, `fox` or `owl`. Crests are `beacon`, `bridge` or `star`. Palettes are `tide`, `clay` or `pine`. Unknown fields, positional arrays and other variants are invalid.
- Rust supplies a globally unique canonical UUID, positive revision and UTC timestamps at millisecond precision. Edits preserve identity and creation time. Unchanged values preserve revision and generation. Active E00/E01 and stale generations block the write. The steward counts once toward the shared 12,500 records and 12 MiB. Import previews include `stewards` (0 or 1).
- Files v1–v8 omit `identity`. They start with no steward and cannot replace a saved one at preview or commit. Daily database snapshots v6–v9 retain their original JSON formats v5–v8. Confirmed v9 replacement can remove a steward after backup.
- Greetings, artwork, keepsakes and acceptance feedback have no stored fields or commands. See [ADR-0012](../docs/decisions/ADR-0012-commonwealth-identity.md) for derivation and accounting.

## Stage 4.7 routines

Migration 009 adds the `routine_definitions` and `routine_occurrences` tables to database **v9**. Complete interchange **v8** and the workspace require `routines` with two arrays, `definitions` and `occurrences`, normalized by ascending UUID. Both collections count toward 12,500 records and 12 MiB. Import previews include both table counts. All rows require a globally unique canonical UUID, positive revision and UTC creation and update timestamps with millisecond precision.

| Record | Fields in addition to metadata |
| --- | --- |
| Definition | `title`, `schedule`, `paused`, `starts_on` |
| Occurrence | `routine_id`, `period_start`, `slot`, `recorded_on`, `status`, saved `title` and `schedule` |

A title is a nonblank single line of up to 120 Unicode scalar values without NUL. Calendar dates use `YYYY-MM-DD` (years 0001–9999). Schedules use exactly one of the following forms.

```json
{"kind":"scheduled","weekdays":[2,5],"keep_open":false}
```

```json
{"kind":"weekly","target":3}
```

The only mutation is `change_routine`. Pass `expected_generation`, `expected_date` (the displayed local date) and a tagged `change`. The result is the committed workspace. A stale generation or date returns a conflict. After an uncertain response, reload and review the saved state.

| Change kind | Required fields | Effect |
| --- | --- | --- |
| `create` | `title`, `schedule` | Start today with no occurrence. |
| `edit` | `routine_id`, `title`, `schedule` | Preserve schedule type and reported history. A schedule change resets the start date. |
| `set_paused` | `routine_id`, `paused` | Stop recording while paused. Resume from today. |
| `record` | `routine_id`, `period_start`, `slot`, `status` | Mark the eligible occurrence or reopen it in place. |

The key `(routine_id, period_start, slot)` is unique. No entry has reward authority.

- Scheduled weekdays are nonempty and strictly increasing, Monday 1 through Sunday 7. Use the scheduled date and slot 1. Record `done` or `skipped`, then `open` to undo. Each resolved interval ends on its recorded date, which must equal the scheduled date unless `keep_open` is true. Resolved intervals for one routine cannot overlap.
- Weekly targets are 1–21. Use Monday of the recorded week. Log `done` in the next slot or undo the last counted slot with `open`. Each week uses a single target. Slots form a consecutive sequence from 1. Completed slots come first in date order. Reopening does not remove a slot.
- Earlier exports must omit `routines`. They initialize both collections empty. Versions 1–7 cannot replace any routine at preview or commit. Older daily database snapshots at v6–v8 export as v5–v7, respectively. Complete v8 replacement may remove absent history after confirmation and backup.

See [routine periods](../docs/decisions/ADR-0011-routine-periods.md) for calendar and editing rules.

## Stage 4.6C handoff

[Copy project context](../docs/specs/STAGE_4_6C.md) produces human-readable text with no import path or authority to change records. It reuses `load_workspace` before preview and copy. The handoff draft lives in the dialog and stays out of storage, backups and exports. Stage 4.6C kept database v8, interchange v7 and the IPC contract unchanged.

## Stage 4.6B extension

Database **v8** adds `flow_steps` and `flow_references` in migration 008. Complete interchange **v7** and the workspace add a required `flow` object with `steps` and `references` arrays, both normalized by ascending UUID. Each row counts once toward the existing 12,500 records and 12 MiB. Import previews include `flow_steps` and `flow_references`.

Both types have a canonical UUID `id`, `objective_id`, positive `revision`, `created_at` and `updated_at`. Reference `label` and `location` are inert text with limits of 120 and 2,000 Unicode scalar values respectively. All required text must contain a non-whitespace character and exclude NUL.

Each step records `status` as `ready`, `blocked` or `done`. A blocked step requires a `blocked_reason` of up to 500 characters. Otherwise it must be null. Every nullable key must be present.

| Step | `current_action_id` | `position` | `description` and `stop_condition` |
| --- | --- | --- | --- |
| Current | Existing saved action of this objective | null | Both null. Read the action itself. |
| Queued | null | Unique, contiguous and zero-based per objective | Both required, up to 2,000 characters each |

A saved action with no current step row is ready. Only one row may point to it. See [ADR-0009](../docs/decisions/ADR-0009-project-flow.md) for the switch transaction and migration policy.

The typed `change_flow` command receives one `input` with `expected_generation`, an active `objective_id` and a tagged `change` object. It returns the committed workspace. Unknown fields and changes are rejected. All targets must belong to this objective.

| `change.kind` | Other fields |
| --- | --- |
| `add_step` | `description`, `stop_condition` |
| `edit_step` | Queued `step_id`, `description`, `stop_condition` |
| `set_status` | `step_id` (null for current or the queued ID), `status`, `blocked_reason` |
| `reorder` | `step_ids` containing every queued ID exactly once |
| `make_current` | Ready queued `step_id` |
| `add_reference` | `label`, `location` |
| `edit_reference` | `reference_id`, `label`, `location` |
| `remove_reference` | `reference_id` |

Unchanged input leaves revisions and generation intact. A stale generation returns `conflict` before mutation. A switch advances the same saved action's revision even if wording is identical. No operation decides acceptance, records a study outcome or grants a reward.

Files through v6 must omit `flow`. They initialize it empty and cannot replace any Project Flow rows. The guard runs at preview and under the replacement lock. Daily SQLite snapshots at v6 and v7 export as v5 and v6 respectively. A full v7 replacement can remove absent records after explicit confirmation and a successful backup.

## Historical Stage 4.6A extension

Database **v7** adds `captures` and `capture_commands` in migration 007. Complete interchange **v6** adds required `inbox: { captures, commands }` in both the saved record set and the IPC workspace. Both arrays normalize by ascending UUID. Import previews add `captures` and `capture_commands`. Each capture and each receipt counts once against the shared 12,500 records and 12 MiB. Versions 1–4 keep their 10,000-record and 10-MiB limits. Version 5 keeps its modern limits. A v5 file at the byte ceiling can add the mandatory empty inbox using compact JSON if necessary.

| Command | Input fields in addition to `expected_generation` | Result |
| --- | --- | --- |
| `create_capture` | `command_id`, `text` | `{ workspace, capture }` |
| `update_capture` | `capture_id`, `change` | `{ workspace, capture }` |
| `promote_capture` | `command_id`, `capture_id`, `project_id`, `title`, `criterion` | `{ workspace, capture }` |

Each command uses one typed `input` argument. Captures have canonical UUID `id`, `created_at`, `updated_at`, positive `revision`, `original_text`, `text`, booleans `completed` and `archived`, and `create_command_id`. Required nullable keys are `linked_objective_id`, `promoted_objective_id` and `promotion_command_id`. Preserve exact input including outer spaces. Both text fields require 1–1,000 Unicode scalar values with non-whitespace content and no NUL, CR, LF, U+2028 or U+2029. Promotion uses existing title and criterion limits of 500 and 2,000.

The change object has a `kind` and exactly one matching value. Use `edit` with `text`, `complete` with `completed`, `archive` with `archived`, or `link` with `objective_id` (explicit null unlinks). Changes require the current generation. No-ops preserve revision and generation. See [allowed transitions](../docs/specs/STAGE_4_6A.md). An update cannot change the original wording or a promotion destination.

Receipts contain `id` (command UUID), `capture_id`, historical `expected_generation`, `input` and `digest`. The input has either `kind: create` and original text under `text`, or `kind: promote` with the original project, title and criterion plus the created `objective_id`. The lowercase SHA-256 digest covers compact Rust JSON of the tuple (id, capture_id, expected_generation, input) in declaration order. Exact replay returns the same identity with its current row and workspace, leaving the current generation intact. Changed payloads return `command_conflict`. A distinct promotion for an already promoted row fails.

The importer validates the complete graph, original text, one-to-one receipts and existing objectives. v1–v5 must omit `inbox` and cannot replace any capture history. Old database v6 snapshots export as v5 for that reason. New snapshots and pre-restore copies preserve both inbox collections. A confirmed v6 replacement may remove absent records, after backing up displaced history.

## Historical Stage 4.5 extension

Stage 4.5 introduced database schema **6** and complete interchange **5**. Immutable migrations 001–005 are followed by `006_daily.sql`, adding `objective_planning`, `work_checkpoints`, and `checkpoint_commands`. Modern envelopes require `daily` alongside all prior Work, `progress`, `study`, and `world` records. H1 remains `h1-ledger-64-v1`, issuance remains `bc-v1`, and River Reach remains `river-reach-v1`.

Existing primary storage receives read-only schema, SQLite quick-check, and foreign-key inspection before a read-write connection is opened; those checks repeat on the operating connection. An absent path can initialize a workspace, but an existing zero-byte or uninitialized primary is rejected. Recovery export reads validated snapshots independently of the primary. This preserves the tested damaged-main/WAL cases without turning backup availability into permission to restore automatically.

`daily.objectives` contains one organizational record per objective: `objective_id`, `status` (`active`, `paused`, `archived`), zero-based `priority`, positive `revision`, and `updated_at`. Priorities uniquely cover the complete objective list; reordering the active subset exchanges its occupied positions while retaining inactive positions. Reactivation therefore returns the objective to its retained place. Objective identity is the organization's key; lifecycle/ordering does not increment the reward parent's revision or change acceptance status. New objectives append. Migration/compatible legacy import uses the previous ID-sorted order, all active, with existing objective update timestamps and unchanged selection. No historical priority decisions or checkpoints are invented.

`selected_objective_id` remains the only durable focus. Explicit selection accepts active objectives or null. Pausing/archiving the focused objective selects the first remaining active priority, or null when none exists. Rest and temporary smaller entries do not call lifecycle commands. Archived context and history remain inspectable.

`daily.checkpoints` contains immutable UUID identity, command UUID, contiguous sequence, objective identity, factual `note`, optional unverified `reference`, fixed `provenance: self_report`, `recorded_at`, `action_id`, `action_revision`, action `description`, `stop_condition`, nullable `resumption_note`, nullable `supersedes`, and nullable `correction_reason`. A correction targets the unsuperseded end of an existing same-objective account chain, carries a nonempty reason, and leaves the original row intact. Notes are limited to 8,000 Unicode scalar values; action/stop/reference/correction reason to 2,000. Explicit null is required for absent nullable input fields.

`daily.commands` preserves the command identity, canonical SHA-256 digest, complete original input (including its original expected generation), and checkpoint identity. Validation checks IDs, complete organization, contiguous sequence, same-parent correction chains, current action identity/revision bounds, exact command correspondence, and global record limits. Organization rows, commands, and checkpoints count toward the modern **12,500-record/12-MiB** limit. Legacy v1–v4 retain their **10,000-record/10-MiB** limits. The bounded modern headroom allows valid Stage 4 records at the old limits to acquire required organizational metadata without losing upgrade/exportability. Normalized arrays sort organization by objective ID, checkpoints by sequence, and commands by ID.

| Command | Input after `expected_generation` | Result |
| --- | --- | --- |
| `set_objective_status` | `objective_id`, `status` | Workspace |
| `reorder_objectives` | `objective_ids` containing each active objective exactly once | Workspace |
| `record_checkpoint` | `command_id`, `objective_id`, `note`, `reference`, `description`, `stop_condition`, `resumption_note`, `supersedes`, `correction_reason` | `{ workspace, checkpoint }` |
| `plan_ordinary_opportunity` | `objective_id`, `meaningful_start`, `cue_at`, `timezone`, `available_minutes` | Workspace |

All use the existing single typed `input` argument and strict unknown-field rejection. Organization commands use optimistic workspace generation checks. Checkpoint replay validates the original identity/payload before checking stale generation; exact retries recover the original checkpoint with the current workspace, while changed payloads return `idempotency_conflict`. An immediate Rust transaction commits changed action/note, checkpoint, command result, and generation together; partial failure rolls back all. This route cannot register evidence, accept accomplishments, create reward slots, or grant BC.

Ordinary planning creates/selects an honestly timestamped ordinary epoch with matching timezone, derives action/criterion snapshots, and calls the existing opportunity validator in the same transaction. It fixes a 900-second window, eligible ordinary priority, and null protocol association. It cannot consume an assignment or pause active E01. Advanced `plan_opportunity` remains available for deliberate formal association and detailed context; existing outcome classifications are unchanged.

Recovery commands take **no renderer path**: `backup_status` and `retry_backup` return `{ state, latest_successful_day, snapshot_count, warning }`; state is checking/idle/running/ready/warning. `preview_recovery` produces the normal ImportPreview from the latest fully validated automatic snapshot. `restore_import` remains the separate replacement confirmation with a displaced-state backup. `export_recovery` opens a native Save dialog and exports that snapshot as complete JSON, including when the primary database cannot open; it never replaces the primary. Export results contain only the chosen basename.

Restore diagnostics are an opt-in engineering facility, not an IPC capability. They require `ASCENSION_RESTORE_DIAGNOSTICS=1` and an isolated verification-package identifier. The fixed profile-local `restore-diagnostics-v1.jsonl` file is bounded to 4 MiB and accepts only the subsystem's format header; unknown files and reparse points are refused. Entries contain controlled phase/operation names, SQLite primary/extended codes, filesystem categories, transaction outcome, displaced-backup completion, and coarse worker phases. They exclude imported contents, record identities, SQL parameters, raw error messages, and private paths. Diagnostic write failure does not alter the restore result. Normal application identifiers cannot enable this facility.

Automatic backups use a private background worker after successful changed-data commits. SQLite's backup API includes committed WAL data. Temporary output is checked using schema, quick_check, foreign keys, and complete application validation, flushed, and finalized without clobbering an existing daily point. Names are `daily-v1-YYYY-MM-DD.sqlite3`, with an internal subsystem ownership/identity/date marker. Inventory and retry do not change workspace generations. The retention set is seven newest daily dates plus the newest point in each of three newest represented months. Only positively verified owned points can be removed after successful protection; unknown, unverified, migration, pre-restore, and user files remain. Existing daily points are never replaced later that day. Snapshots from unsupported database versions remain untouched and require explicit future compatibility work. Same-device snapshots are not off-device backups.

Import preview adds `objective_planning`, `checkpoints`, and `checkpoint_commands` counts. v1–v4 imports cannot replace changed lifecycle/order or checkpoint/command history; prior reward/study/world restrictions remain. Complete v5 replacement preserves exact identities and explicitly removes records absent from the selected file, after a complete recovery copy. Legacy compatible records upgrade with honest defaults. No merge, reset, cascading objective deletion, or automatic corrupt-database replacement is introduced.

## Stage 4 extension

Stage 4 database schema was **5** and complete interchange was **4**. `005_world.sql` adds `world_chapter`, `world_spending`, and `world_commands`; migrations 1–4 and issuance policy remain unchanged. Stage 4 record sets require `progress`, `study`, and `world`. The v4 envelope explicitly preserves the prior `h1-ledger-64-v1` policy; it does not reinterpret the H1 instrument. River Reach content is separately frozen as `river-reach-v1`.

`world` contains required `chapter` (explicit null before entry), `spending`, and `commands`. The complete chapter contains its stable identity/revision/content version, funded capacity, active placements, optional blueprint/reservation, selected route, one previous layout, immutable completion, and sandbox-alternative count. Spending preserves amount, added capacity, issuance prefix, FIFO issuance-entry allocations, command ID, and timestamp. Committed commands preserve their original canonical input/digest, contiguous sequence, issuance prefix/amount, timestamp, and original result. Exact strict types are in `src-tauri/src/world.rs` and frontend transport types in `src/world/types.ts`.

| Command | Input | Result |
| --- | --- | --- |
| `load_world` | None | Authoritative chapter, derived bank/capabilities, supported site/building/route definitions, retained corrected-credit attribution |
| `preview_world` | `chapter_id`, `content_version`, full proposed `placements` | Geometry legality, free-layout legality, errors, occupied/funded/additional sites, capabilities and route deficits |
| `world_command` | `command_id`, `schema_version: 1`, `content_version`, `expected_world_revision`, `chapter_id`, tagged `operation` | `{ workspace, result }` after commit |

World initialization uses revision 0 and a null chapter reference. Other operations use the current chapter UUID and revision. Supported operation kinds are `initialize`, `select_route`, `queue`, `replace_queue`, `reserve`, `cancel_queue`, `complete_construction`, `reconfigure`, `undo`, and `complete_chapter`. Queue/replacement takes only building type, exact site IDs, and `reserve_available`; reconfiguration takes placements with optional retained building IDs. No command accepts a price, capability, spend amount, reward authority, or arbitrary path.

Every consequential command runs under the repository's immediate write transaction. Canonical exact-ID replay returns the original committed result before stale checks; altered payload returns `idempotency_conflict`. New commands recheck study access, revision, issuance, reservation, spatial legality, capacity, and limits. A normal stale decision returns `conflict`. Gameplay is withheld during active E00/E01 (`study_active`); explicit pause/leave remains a separate existing study command. World operations rotate workspace generation, invalidating stale import previews, without changing Work record revisions.

The result includes command/chapter IDs, committed world revision, original spent/reserved/available/funded amounts, and optional blueprint/building/spend/ending IDs. An exact retry's original amounts can differ from the accompanying current workspace. Refresh the world view after commit; retain the same command payload for a retry after response loss. A new decision needs a new ID and inspected current revision.

Six lowercase site IDs (`a1`, `a2`, `a3`, `b1`, `b2`, `b3`) form a fixed two-row, three-column grid. Specialists occupy two shared-edge sites; mixed buildings occupy one; copies are capped at two per type. Build definitions and route thresholds are returned from Rust's one versioned content definition. Preview geometry errors cannot produce a qualifying route; a legal geometry may still require additional capacity. Preview never commits.

`wallet_bc` remains cumulative issued credit. The separate bank is `available = issued - spent - reserved`. Spend is irreversible, capped at 24, and funds `spent / 4` reusable site capacity (maximum six). Capacity belongs to the province, not individual coordinates. Construction charges only additional footprint beyond unused owned capacity. Atomic replacement releases the old hold and derives the new one; cancellation releases only a hold. Partial reservations provide no building or capability. Reconfiguration/undo require no active queue and cannot change funded capacity, spending, or issuance.

The first explicitly confirmed qualifying route snapshots its exact layout/capabilities, content version, investment, identity, timestamp, and authored ending. Later sandbox configurations preserve it. Corrections retain issued credit and investments; FIFO attribution is shown at province-capacity level without claiming that a particular rearranged building proves an accomplishment.

Interchange validation reconstructs each chapter-specific transition against its recorded issuance prefix and verifies command digests/results, FIFO spend, funded capacity, queue, layout, undo, and Chronicle before restore. Missing history, forged projections, unsupported content, overlap, diagonals, excessive copies, invalid IDs, unfunded buildings, overspending, duplicate spends, and impossible endings fail without mutation. Shared 10,000-record/10-MiB limits include world history. A modern complete replacement requires preview and a complete durable recovery backup. v1/v2/v3 replacement is rejected whenever local world history exists, including zero-spend initialization; prior reward/study legacy restrictions also apply.

Import preview adds `world_commands`, `world_spends`, `world_buildings`, `world_reserved_bc`, `world_spent_bc`, `world_funded_sites`, and `world_endings` to both count sets. Restoring v4 preserves all world replay identities and reservations; repeating an equivalent restore does nothing. Older compatible records upgrade to an empty world without issuing or spending credit. There is no merge or reset command.

## Stage 3c extension

The Stage 3c database version was **4** and complete portable interchange version was **3**. Migration `004_study.sql` is additive; it does not change any Stage 3b reward tables or policy. Every Stage 3c record set requires the complete `progress` and `study` objects. Exact strict Rust records and command inputs are defined in `src-tauri/src/study.rs`; renderer types are in `src/platform/client.ts`.

Interchange **v3 itself binds every workspace to `h1-ledger-64-v1`**, including workspaces with no study manifest: exactly the first `min(64, issued BC)` fixed authored units are restored. Thus the envelope's preserved schema version carries the H1 policy even when all study collections are empty. Changing this policy requires a new supported interchange version; an unsupported version is rejected. Manifest `presentation_policy` repeats this fixed contract for protocol review and must match it.

`study` contains the required arrays `epochs`, `manifests`, `protocol_events`, `opportunities`, `assignments`, `outcomes`, `exposures`, `burdens`, `reflections`, and `preferences`. All identities are canonical UUIDs and globally unique across Work, progress, and study records. All new rows are immutable; corrections and lifecycle decisions append rows. Ordinary commands perform targeted inserts under the existing immediate transaction and optimistic workspace generation check. Study commands cannot create or change reward grants, ledger entries, acceptance records, or reward slots.

The **IPC Workspace is a safe view**, distinct from the complete export: manifests omit the randomization `seed` and full `allocation`, and include a derived lifecycle `status`. Assignment `condition` is null until its prospective preview boundary. Opportunities include a derived `outcome_state`; no observation after an expired window projects as missing without inventing a report or a latency. The view adds `presentation: { opportunity_id, condition, boundary, world_allowed, enabled }`, where `boundary` is `none`, `preview`, or `checkpoint`. Reading this projection never records delivery or awareness. Complete exports preserve the exact seed, all allocations, raw rows, and original event identities. Do not round-trip a renderer Workspace as an import record set.

| Command | Required fields after `expected_generation` | Result |
| --- | --- | --- |
| `create_schedule_epoch` | `label`, `effective_from`, `timezone` | Workspace |
| `configure_study` | `phase: e00 \| e01`, `epoch_id` | Workspace; configured, never automatically active |
| `transition_study` | `manifest_id`, `status`, `reason`, `acknowledgements: string[]` | Workspace; append lifecycle decision |
| `plan_opportunity` | `objective_id`, `epoch_id`, `manifest_id`, `domain`, `meaningful_start`, `cue_at`, `timezone`, `window_seconds`, `eligible`, `unavailability`, `priority`, `available_minutes`, `deadline_at`, `context` | Workspace; snapshot saved action and criterion identity, lock eligibility, atomically assign if applicable |
| `record_opportunity_outcome` | `opportunity_id`, `report`, `started_at`, `precision`, `uncertainty_seconds`, `note`, `technical_failure`, `uncertainty_reason`, `correction_reason`, `priority_advanced`, `quality_note`, `acceptance_id` | Workspace; append observation or reasoned correction |
| `record_study_exposure` | `opportunity_id`, `kind`, `note` | Workspace; append delivered, seen, or deviation observation |
| `record_study_burden` | `opportunity_id`, `category`, `minutes`, `note` | Workspace; exclusive estimated minutes |
| `record_study_reflection` | `manifest_id`, `note` | Workspace; optional factual weekly reflection |
| `set_construction_enabled` | `enabled: boolean` | Workspace; persistent, versioned optional-view preference |

Nullable fields must be present explicitly as null. Unknown fields, duplicate JSON keys, invalid enums, noninteger counts, and invalid references are rejected. Study timestamps are canonical UTC milliseconds in years 1900–2200; timezone context is separately retained as user/browser-supplied text. Work domain, priority, and context remain self-report, never clinical inference. The backend obtains the project, action identity/revision/text/stop condition, and primary criterion identity/version plus description/registry-revision snapshot from the saved objective; the renderer cannot submit replacement snapshots.

### Prospective observation rules

Planning must precede the cue. The default study window is 900 seconds. Ordinary opportunities support a prospectively chosen 60–86,400-second window; configured E00/E01 protocols freeze 900 seconds. Availability is 1–1,440 estimated minutes. Eligible opportunities cannot simultaneously declare known unavailability; ineligible opportunities require it. Nothing is created on an unscheduled day. No scheduled opportunity can be deleted or retrospectively made ineligible through an ordinary command.

Reports are `started`, `nonstart`, or `unknown`, with `exact`, `approximate`, or `unknown` timing. An exact first start in the inclusive cue/window boundary yields `observed_start` and exact latency. An approximate start carries a positive uncertainty interval; it establishes a within-window start only when the entire interval fits, and never creates an exact latency. If the interval crosses a boundary, the result remains missing with an uncertainty reason after the window. An unresolved report while the window is open is rejected with a pending explanation. A nonstart is accepted only after the window and stores `censored_at_seconds`, with null latency. A known first start after the window retains its start timestamp and late-start flag, while the primary outcome remains a censored nonstart. Unknown timing never manufactures a timestamp or known 900-second latency.

Every subsequent observation requires `correction_reason` and references the immediately preceding observation through `supersedes`; earlier observations remain present. `priority_advanced` and `quality_note` are optional domain-specific observations. An optional `acceptance_id` must reference an existing Stage 3b acceptance for the same objective; it grants no new authority or credit.

### Study protocol and presentation

E00 has no allocation. E01 freezes 60 opportunities in 15 balanced blocks of four, with two `d` and two `d_plus_b` in each. A UUID-v4 seed feeds the documented `sha256-fy-v1` counter stream, rejection sampling, and Fisher–Yates shuffle; SHA-256 of serialized allocation verifies the exact sequence. The sequence is frozen at configuration. Originally eligible opportunities consume positions transactionally before the 60-second preview boundary; ineligible plans consume none. Overlapping E01 presentation windows are rejected. Exhaustion requires a new explicit protocol decision, never automatic extension or rerandomization.

Lifecycle decisions use `configured`, `ready`, `active`, `paused`, `completed`, and `abandoned`. E01 cannot move directly from configured to active. Activation/resumption requires a reason containing the owner's feasibility decision and the exact acknowledgements `e00_assessed`, `frozen_protocol`, `schedule_epoch`, `assignment_and_window`, `matched_support`, `as_assigned_analysis`, and `voluntary_stop`. The app records that acknowledgement; it cannot verify human feasibility from engineering tests. At most one study is active at any time, including historical intervals. Declaring a new epoch pauses active E01 assignment and preserves every existing assignment. Each planned study opportunity references its explicit active protocol decision. Epoch and manifest records remain immutable; a new epoch requires a new protocol configuration for new-epoch opportunities.

The declared preview runs from cue minus 60 seconds to cue. The checkpoint becomes available after the observation window; construction remains hidden during the window and before the assigned boundary. D receives matched numeric progress and no automatic construction. D_PLUS_B adds the scene only at those boundaries while construction is enabled. Leaving/pausing the study remains possible. Optional viewing outside a study is recorded separately; an active-study voluntary override requires an explicit reason. Exposure kinds distinguish `cue_delivered`, `preview_delivered`, `checkpoint_delivered`, `seen`, `voluntary_world`, and `deviation`. A delivered view is never evidence of being seen. No background notification or app-closed delivery is fabricated.

Assignment and exposure snapshots preserve their authoritative `ledger_sequence` and issued-BC prefix, plus the saturation flag. Assignment prefixes cannot decrease with allocation position. Exposures also require the exact `preference_sequence` that governed construction visibility (alongside their `protocol_event_id` and `ledger_sequence` references), so later toggles (including those in the same millisecond) cannot reinterpret whether delivery was permitted. The renderer's fixed `h1-ledger-64-v1` scene uses `min(64, workspace.progress.wallet_bc)`; retained correction credits remain in the ledger, and credits above 64 remain valid without extending the scene. `preferences` stores append-only construction visibility decisions; hiding the view persists through restart and restore.

Burden categories are `planning`, `logging`, `review`, `game`, `correction`, `other`, and `useful_work`. Each entry declares exclusive user-estimated minutes, bounded at 1,440; useful work is separate from management burden. No unrelated application activity or nested automatic interval monitoring is collected.

### Complete restore and compatibility

Modern v3 export/restore preserves all original study rows, frozen assignments, missing/unobserved opportunities, corrections, exposure distinctions, preferences, and Stage 3b authority history. Validation checks deterministic allocations/hashes, causal lifecycle references, assignment positions, timing/classification, ledger prefixes, global identities, references, and complete reward invariants before replacement. The existing shared 10,000-record and 10-MiB limits include every study row. No silent truncation occurs.

Legacy v2 can initialize a compatible workspace with empty study fields. Any v1/v2 replacement is rejected if local study history or presentation preferences exist. The prior v1 earned-credit protection also remains. Restore preview reports opportunity, assignment, outcome-event, manifest, epoch, exposure, burden, and reflection counts in addition to inherited authority counts. Explicit replacement saves a complete durable pre-restore v3 backup before its transaction. Migration saves a coherent SQLite backup of the old schema before additive changes; any failure preserves the original database.

## Stage 3b extension

The Stage 3b database version was 3 and complete interchange version was 2. The Stage 3a section below remains the legacy v1 input contract. Every current `Workspace` also has a required `progress` object. Its exact strict types and validation are in `src-tauri/src/progress.rs`; the renderer types are in `src/platform/client.ts`. The architecture and compatibility policy are recorded in ADR-0004.

Interchange v2 retains the v1 top-level work collections and selection, sets `schema_version: 2`, and requires `progress`. Its collections are `parents`, `slots`, `criteria`, `evidence`, `validators`, `snapshots`, `acceptances`, `corrections`, `grants`, `ledger`, `audit`, and `commands`, plus `registry_revision` and a checked `wallet_bc` projection. All are required. No local workspace generation is added at envelope level; historical acceptance command payloads retain their original expected generation for exact idempotent replay. Objective criterion text is a checked projection of the latest primary-lineage criterion, never a second mutable stored definition.

Each correction carries its monotonic `registry_revision`; subsequent acceptance requires a review at or after that correction. Accepted snapshots and acceptance records must correspond in both directions. Each ledger entry has a contiguous issuance `sequence`; committed commands retain `ledger_sequence` so their original balances can be validated against the exact historical prefix. These are causal and accounting identities, independent of wall-clock ordering.

| New command | Result after durable commit |
| --- | --- |
| `save_criterion` | Complete `Workspace`; edit draft or create a same-lineage prospective version |
| `lock_criterion` | Complete `Workspace`; freeze version and positive integer slot allocation |
| `record_evidence` | Complete `Workspace`; append honestly labeled evidence or explicit supersession |
| `review_progress` | `{ workspace, snapshot }`; complete registered applicable evidence and missing/conflict status |
| `accept_progress` | `{ workspace, result }`; result contains `acceptance_id`, `grant_id`, `issued_bc`, original `balance_bc`, and `retained_reward` |
| `correct_acceptance` | Complete `Workspace`; append incorrect-acceptance or historical-reopened correction |
| `reject_review` | Complete `Workspace`; reject pending review with reason, no issuance |

All use one `input` argument and reject unknown fields. Definitions include exact UUIDs, criterion lineage/version, expected generation, factual summary and assistance where applicable. Acceptance additionally requires command schema version 1, UUID command ID, expected parent revision, snapshot ID/digest, and evidence IDs. It never accepts amount, actor, trust privilege, or policy override. The backend canonicalizes reference order; exact committed replay precedes stale checks. Retry the same logical acceptance with the same command ID and payload. An idempotent result's original balance can be older than the accompanying current workspace; the UI displays the latter's derived wallet.

New controlled error codes include `busy`, `stale_review`, `evidence_ineligible`, `idempotency_conflict`, `unavailable_authority`, and `unsafe_legacy_import`. Required unavailable validators stay missing, never fabricated. No production trusted-validator registration command exists.

Import preview adds original incoming `schema_version`, a clear `warning`, and both current/incoming counts for criteria, evidence, snapshots, acceptances, corrections, grants, ledger, committed commands, and wallet BC. Legacy v1 cannot replace local earned history. Modern whole-state replacement is explicit and backed up. All work and progress collections count toward the shared 10,000-record and 10-MiB complete-export limits. Referenced snapshots contain frozen evidence copies for historical interpretation; their bytes count toward the export limit.

## Historical Stage 3a contract

This is the accepted frontend/backend implementation contract. All field names and command inputs use `snake_case`. Rust validates every input and owns durable state. The record model and replacement policy are explained in [ADR-0002](../docs/decisions/ADR-0002-stage-3a-records-and-restore.md).

## Records

The following TypeScript describes JSON transported over the narrow Tauri command API. `Uuid` is a canonical lowercase, hyphenated UUID string. `UtcTimestamp` is an RFC 3339 UTC timestamp ending in `Z`, with exactly millisecond precision, for example `2026-10-16T12:00:00.000Z`. `revision` is an integer from 1 through 4,294,967,295.

```ts
type Uuid = string;
type UtcTimestamp = string;

interface RecordMetadata {
  id: Uuid;
  revision: number;
  created_at: UtcTimestamp;
  updated_at: UtcTimestamp;
}

interface Project extends RecordMetadata {
  title: string;
}

interface Objective extends RecordMetadata {
  project_id: Uuid;
  title: string;
  criterion: string;
}

interface NextAction extends RecordMetadata {
  objective_id: Uuid;
  description: string;
  stop_condition: string;
}

interface ResumptionNote extends RecordMetadata {
  objective_id: Uuid;
  text: string;
}

interface Workspace {
  generation: Uuid;
  selected_objective_id: Uuid | null;
  projects: Project[];
  objectives: Objective[];
  actions: NextAction[];
  notes: ResumptionNote[];
}
```

All IDs across the four record collections must be globally unique. Every objective references an existing project; every action/note references an existing objective. There is at most one action and at most one note for each objective. A note may exist independently of an action. Selection is null or references an existing objective. The criterion is an explicit conceptual record embedded in its objective and shares its identity and metadata.

Rust assigns IDs and timestamps on creation. Creation starts at revision 1 with equal creation/update times. Changed record fields preserve ID and creation time, update the timestamp, and increment the revision with checked arithmetic. Unchanged fields preserve the complete record. Timestamp ordering is not used for conflict resolution or import authority; local wall clocks can change. UUID relations cannot be changed by update commands.

## Text and resource limits

Lengths count Unicode scalar values, not UTF-8 bytes or UTF-16 code units. Preserve accepted text exactly; do not silently truncate or rewrite user-authored criteria/actions. Required text must contain a non-whitespace character and must not contain U+0000.

| Field | Maximum length |
| --- | ---: |
| Project title | 120 |
| Objective title | 500 |
| Objective criterion | 2,000 |
| Action description | 2,000 |
| Action stop condition | 2,000 |
| Note text | 8,000 |

The workspace/import permits at most 10,000 records total across all four collections. Imports permit at most 10 MiB (10,485,760 bytes), enforced while reading as well as against initial file metadata. JSON is UTF-8. Unknown object fields, missing fields, invalid primitive types and duplicate object keys are rejected. An absent optional note is represented by `null` in a save input and by no note record in an export. A whitespace-only note supplied to `save_work` is treated as clearing the note; stored/imported note records must contain non-whitespace text. The backend rejects any mutation whose export would exceed the import file-size limit, so every accepted workspace remains exportable and reimportable.

## Commands

Each input-bearing command uses one Tauri argument named `input`:

```ts
invoke<Workspace>("create_project", {
  input: { expected_generation: workspace.generation, title: "Sample project" },
});
```

Commands without input use `invoke<Result>("command_name")`. Mutations return a complete authoritative `Workspace` only after commit. The frontend must retain unsaved input on failure and must not announce durability before success. `expected_generation` is a required optimistic-concurrency check; stale state returns `conflict` with no change. No-op mutations preserve generation and revisions.

| Command | `input` shape | Result |
| --- | --- | --- |
| `load_workspace` | No input | `Workspace` |
| `create_project` | `{ expected_generation, title }` | `Workspace` |
| `update_project` | `{ expected_generation, id, title }` | `Workspace` |
| `create_objective` | `{ expected_generation, project_id, title, criterion }` | `Workspace` |
| `update_objective` | `{ expected_generation, id, title, criterion }` | `Workspace` |
| `select_objective` | `{ expected_generation, id: Uuid \| null }` | `Workspace` |
| `save_work` | `{ expected_generation, objective_id, description, stop_condition, note: string \| null }` | `Workspace` |
| `export_workspace` | No input | `ExportResult \| null` |
| `preview_import` | No input | `ImportPreview \| null` |
| `restore_import` | `{ token: Uuid, expected_generation: Uuid }` | `RestoreResult` |

All IDs and `expected_generation` values in the table are UUID strings. `create_objective` selects the new objective in the same transaction. `select_objective` persists the user's selection. `save_work` atomically creates/updates the objective's one action and optional note; editing preserves their existing IDs. Clearing a note removes it; a subsequent new note receives a new ID. There are no project/objective delete or completion commands.

```ts
interface RecordCounts {
  projects: number;
  objectives: number;
  actions: number;
  notes: number;
}

interface ExportResult {
  file_name: string;
}

interface ImportPreview {
  token: Uuid;
  generation: Uuid;
  file_name: string;
  current_counts: RecordCounts;
  incoming_counts: RecordCounts;
}

interface RestoreResult {
  workspace: Workspace;
  backup_created: boolean;
  unchanged: boolean;
}

interface CommandError {
  code:
    | "invalid_input"
    | "conflict"
    | "invalid_import"
    | "unsupported_schema"
    | "storage_error"
    | "backup_failed"
    | "file_error";
  message: string;
}
```

Errors are rejected command results with the `CommandError` shape. Messages describe a field/problem safely without raw input contents, SQL or absolute paths. Filename results contain only the selected basename. Canceling a native file dialog returns `null`. The UI treats it as cancellation.

`export_workspace` exports the committed saved state through a Rust-owned native save dialog. `preview_import` opens a Rust-owned native open dialog, validates the whole chosen export, and retains its parsed contents in backend memory. A new preview supersedes the prior token. `generation` captures the workspace shown as the replacement target. The frontend displays both count sets and explicitly warns that restoration replaces local records; the separate confirmation button says **Replace local records**.

`restore_import` accepts the preview token and generation, not paths or replacement records. If the workspace has changed, preview again. Confirmation creates a durable pre-restore JSON backup before an atomic replacement, and preserves every imported record field. Successful restore consumes the token. If incoming normalized records/selection equal local state, return `{ workspace, backup_created: false, unchanged: true }`; otherwise return `{ workspace, backup_created: true, unchanged: false }`. Failures preserve the existing valid workspace.

## Interchange schema version 1

```ts
interface RecordSet {
  format: "ascension-records";
  schema_version: 1;
  selected_objective_id: Uuid | null;
  projects: Project[];
  objectives: Objective[];
  actions: NextAction[];
  notes: ResumptionNote[];
}
```

All properties are required, including empty arrays and null selection. Every record uses the exact shape above. No local workspace generation, database schema version, app path, source filename or import token appears in this envelope. Export arrays are ordered by ID. Import accepts any array order; equivalence compares complete records by identity plus selection, not input array order or JSON whitespace. IDs, revisions and timestamps are never regenerated during restore. Unsupported schema versions fail before mutation.

A minimal valid empty record set is:

```json
{
  "format": "ascension-records",
  "schema_version": 1,
  "selected_objective_id": null,
  "projects": [],
  "objectives": [],
  "actions": [],
  "notes": []
}
```

Only synthetic fixtures belong in this public repository. Application databases, exports containing real work and runtime backups do not.
