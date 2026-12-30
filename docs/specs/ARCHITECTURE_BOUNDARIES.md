# Ascension architecture boundaries

[Stage 4.11](STAGE_4_11.md) displays the package version without another command. Only the latest recovery status request may update the panel. Saved workspace generation, recovery inventory and export identity remain separate. The optional verification harness reads only explicitly selected prior synthetic runs and tests a copy under a fresh identifier. The normal identifier, schema and authority boundaries are unchanged. See [ADR-0015](../decisions/ADR-0015-windows-candidate.md).

[Stage 4.10](STAGE_4_10.md) derives Weekly Review in the renderer from the workspace already loaded by Work. It follows the existing local calendar and correction rules. Selecting weeks and paging through recorded activity cannot issue a command, change focus in saved records or create evidence. The current priority order is shown separately because prior orders are unavailable. See [ADR-0014](../decisions/ADR-0014-weekly-review.md).

[Stage 4.9](STAGE_4_9.md) keeps the original inputs for open editors in memory. A refresh can change the saved workspace while a draft remains available to copy. The interface checks for conflicting changes and ignores superseded reads. Only existing Rust commands can commit an edit, restore records or spend credits. See [ADR-0013](../decisions/ADR-0013-draft-safety.md).

[Stage 4.8](STAGE_4_8.md) adds a single optional steward in database v10 and export v9. Rust validates generation, study availability and appearance on save. World derives keepsakes from permanent site funding and the original ending. Work can display committed issuance and the remaining blueprint cost on request. Neither view can award, reserve, spend or change evidence through these features. See [ADR-0012](../decisions/ADR-0012-commonwealth-identity.md).

[Stage 4.7](STAGE_4_7.md) adds routines with calendar dates and weekly counts. The renderer projects the current period. Rust validates it inside the same transaction as the generation check and occurrence write. Routine history belongs to the private workspace, complete export v8 and database v9. It has no evidence, study, currency or World authority. See [ADR-0011](../decisions/ADR-0011-routine-periods.md).

[Stage 4.6C](STAGE_4_6C.md) builds a plain-text handoff in the Work dialog from a narrow selection of saved fields and temporary constraints. The only external operation is a user-requested clipboard write after preview. The existing workspace read checks for changes. No new command, WebView capability, storage or integration is needed. See [ADR-0010](../decisions/ADR-0010-context-handoff.md).

[Stage 4.6B](STAGE_4_6B.md) adds a per-objective queue, explicit step status and text references in database v8 and interchange v7. Rust validates ownership, ordering and action switches. The existing saved action remains the sole current text and stop condition. Checkpoints and opportunities retain their snapshots. References are inert and cannot become trusted evidence. See [ADR-0009](../decisions/ADR-0009-project-flow.md).

[Stage 4.6A](STAGE_4_6A.md) adds typed local capture commands and a searchable inbox. Rust owns replay, validation and transactional objective creation. The frontend filters the current workspace in memory. Capture never registers evidence or issues credits. Database v7 and interchange v6 retain earlier authority and recovery boundaries. See [ADR-0008](../decisions/ADR-0008-capture-and-promotion.md).

Stage 4.5 authorization: [STAGE_4_5.md](STAGE_4_5.md) extends daily Work organization, factual checkpoint history, voluntary support, ordinary opportunities, and automatic local recovery. Additive database v6 and complete interchange v5 preserve all prior authorities. The existing selection remains the only focus identity. Checkpoints atomically save context but cannot issue rewards or become evidence. A background SQLite backup worker keeps recovery status separate from successful edits; native-only export and validated preview/confirmation retain filesystem and replacement authority in Rust. See [ADR-0007](../decisions/ADR-0007-daily-work-and-recovery.md). No AI, remote dependency, real study activation, or Stage 5 is authorized.

Stage 4 authorization: the owner approved [STAGE_4.md](STAGE_4.md) after merged Stage 3c `7b522be`. A separate Rust world module may reserve and spend existing fictional credit for one six-site River Reach chapter. Stage 3b retains sole issuance and evidence authority. H1 and frozen study protocols remain unchanged; H2 is withheld during active E00/E01. Additive database v5 and complete interchange v4 preserve all earlier records. No AI, remote services, Stage 5, or real study activation by the agent. See [ADR-0006](../decisions/ADR-0006-river-reach-economy.md). Earlier stage exclusions below are historical boundaries extended only by their subsequent explicit authorizations.

Stage 3c authorization: after merged Stage 3b, the owner approved [STAGE_3C.md](STAGE_3C.md). Additive opportunity/study persistence and a fixed presentation-only H1 scene extend the historical exclusions below. Stage 3b alone still owns reward authority; no opportunity or scene operation can mint or spend. Stage 4 and real E01 activation by the implementation agent remain excluded. See ADR-0005.

Stage 3b authorization: the owner approved the extension in [STAGE_3B.md](STAGE_3B.md) after PR #1 merged. The Stage 3a separation below remains the baseline. Stage 3b adds private Rust criterion/evidence/acceptance/issuance transactions and complete interchange v2; ordinary mutations must use targeted writes. Later game, AI, scanning, experiments, and spending remain excluded. The historical "do not implement" section below describes the original Stage 3a boundary, not a prohibition on the now-authorized Stage 3b subset.

## Initial implementation approach

A small local desktop application, **not** microservices. UI: React/TypeScript/Vite. Shell: Tauri 2. Domain and persistence: Rust with typed Tauri commands and `rusqlite` backed by SQLite. The data layer must be private to Rust; no generic SQL plugin exposed to the renderer. The implementation agent must verify installed Windows prerequisites and compatible versions before scaffolding.

```text
User → React Work view → Typed commands → Rust domain / validation
                                          ↓
                                  SQLite repository
                                          ↓
                             Versioned export / import
```

## Initial code layout (illustrative, not a scaffold)

```text
src/work/                      Work-first UI
src/platform/                  Narrow typed Tauri command client
src-tauri/src/commands/        Whitelisted, typed commands
src-tauri/src/domain/          Domain models and validation
src-tauri/src/storage/         SQLite repository and migrations
src-tauri/migrations/          Versioned migration files
contracts/                     Exchange schemas and synthetic fixtures
src-tauri/tests/               Real temporary SQLite integration tests
src/**/__tests__/              UI tests where appropriate
```

No service process, remote account, vector index, model adapter, game engine, generalized plugin system or two-way task synchronization.

## Authority and reliability

- The human selects goals, meaning and stopping criteria. A task click has no completion authority.
- Backend commands validate identifiers, relations, input shape, and permitted state transitions.
- Every mutation is committed durably before reporting a successful save; failures must be visible and recoverable.
- Export is structured and versioned; import parses/validates into a staging representation before changing current data.
- Choose explicit policy for restoring an export vs. merging; do not silently overwrite local records or regenerate IDs. Tests must exercise each supported behavior.
- Failed or unknown-version imports must leave existing records intact.
- Backups and migration behavior must be explicitly tested before storage is relied on for real use.
- Repository tests and examples must use synthetic data; real private content never enters test fixtures.

## Future separation — do not implement in Stage 3a

Later modules may include opportunities/experiment logging, evidence and user acceptance, deterministic reward settlement, optional H1 construction, AI suggestions, and H2 strategic game state. Their interfaces should remain conceptually separable, but **do not prematurely build their schemas, services, mocks or empty frameworks**. The application should support future extension through stable domain boundaries and migrations, not speculative infrastructure.

The longer internal Phase 5 specification calls for typed backend transactions and separately controlled credit/evidence authority in later stages. Stage 3a must **not** implement reward rules yet.
