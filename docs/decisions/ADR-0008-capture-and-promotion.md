# ADR-0008 — Durable captures and explicit promotion

**Status** Accepted for Stage 4.6A

## Decision

Keep one editable row for each capture. Original text, creation time, identity and the creation command remain fixed. Independent completion and archive flags let a restored item return to its previous state. A contextual link can change or be removed. Promotion is permanent. The database protects the original values, sequential revision, unique promoted destination and receipt relationships. Rust additionally checks the graph and input limits on read, import and before commit.

Capture and promotion each have a durable receipt. An immediate SQLite write transaction serializes independent writers. Before checking the current generation, Rust looks up the original command UUID and compares the complete request. A replay returns the same identity and its current state. Returning an earlier row could undo later edits in the UI. A changed request conflicts. A fresh request checks the live generation. Edits use that generation without creating a receipt, and an unchanged edit leaves it alone.

Both ways to create an objective call `append_objective` and the same targeted Work writer. Only ordinary creation selects the new ID. Planning and the existing progress initializer run inside that transaction. Failure to store the capture or receipt rolls back every row, including the parent, criterion, slot and generation. The progress authority remains responsible for any later acceptance.

## Consequences

The renderer can search the existing workspace locally without a second index or new query API. The two inbox collections count toward the existing size and record limits. Receipts retain original request text to make retries unambiguous. Treat exports and recovery copies as private, even for archived items.

Database v7 adds two tables. Complete interchange v6 requires an inbox even when empty. Earlier formats can upgrade into empty inboxes only. Older daily snapshots remain readable as v5 exports so they cannot silently erase newer captures. An explicitly confirmed complete v6 replacement can replace history after backing up the displaced records. The generation is renewed on replacement, while committed command inputs keep their historical generation. A receipt checksum detects incidental changes. A portable export cannot authenticate its author.
