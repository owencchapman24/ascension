# ADR-0010 — Previewed plain-text handoff

**Status** Accepted for Stage 4.6C

## Decision

Build the handoff in memory from the existing validated workspace. Keep the database at v8 and the complete JSON interchange at v7. There is no new Tauri command, plugin, permission, delivery service or persisted sharing history.

The renderer takes a small set of fields from the focused active objective and its authoritative saved action. It resolves checkpoint corrections within that objective before taking the 20 most recent remaining notes by descending sequence. Reference choices are sorted by label and then ID. Selection IDs have to resolve within that set. The picker uses checkpoint dates and internal identifiers, which the formatter omits from the output.

The formatter emits fixed headings and indented user text separated by line feeds. It normalizes line endings, treats markup as text and rejects invalid input without truncation. Constraints and choices exist only for the lifetime of the dialog. The [stage specification](../specs/STAGE_4_6C.md) gives an example.

## Consent and freshness

A read of `load_workspace` precedes each preview and copy. Compare both the generation and projected fields to the original selection. This also detects replacement text under matching identifiers. A changed selection requires another review. The check and clipboard write are separate operations. A concurrent save after the check can make the context old, but cannot substitute new wording into an approved preview.

The copy control passes the exact reviewed string to `navigator.clipboard.writeText` and waits for confirmation. Disable duplicate actions while pending. On refusal or missing support, leave the preview selected for manual copying. Never inspect the system clipboard, clear a previous copy on close or include private text in error messages. Browser and operating system clipboard settings remain under the user's control.

## Consequences

The user chooses where to paste and what to do with a reply. The app has no destination account, file reader, repository connection or incoming update channel. Neither a copy nor a reply can establish completion or issue Build Credits. The normal backup and restore paths have no handoff records to process.
