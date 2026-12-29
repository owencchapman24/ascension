# ADR-0011 — Routine periods and occurrence identity

**Status** Accepted for Stage 4.7

## Decision

Keep routines independent of projects, the study schedule and reward accounting. Store definitions and reported occurrences. Compute the current date or week when the user opens Routines. This keeps a long absence from filling the database with invented work or missed entries.

Each occurrence has a stable UUID and a unique key comprising the routine ID, a local period start and a one-based slot. Rust validates the requested key against the device's local date inside the generation-checked write transaction. A log uses an explicit slot and desired state. Two writers cannot turn one reviewed action into two increments. After a lost reply, reload the committed state and review it. There is no automatic replay or blind increment.

## Calendar rules

- Use local calendar dates for periods and UTC milliseconds for record metadata. A local day can have more or less than 24 hours. The renderer does calendar arithmetic on date fields and refreshes on local midnight, focus, visibility changes and explicit reload. A clock crossing while an edit is open requires review. Previously reported dates never shift with a time zone.
- Scheduled dates use slot 1. For a routine that keeps one open, find the first selected weekday since creation, resume or schedule change and after the last resolved day. Looking forward at most seven days finds the candidate. A late report stores both the scheduled date and the day it was resolved. This covers the interval with one entry. Default routines offer only the current day.
- Weekly targets use Monday as the key date. Each logged activity takes the next slot. Completed slots must be consecutive from 1 and ordered by recorded date. Multiple slots can have the same day. Undo reopens only the last completed slot. Reopened slots retain their identity. All slots in a week share the target from the first report.
- A routine keeps its original schedule type. A renamed routine retains past entry titles. Re-reporting a reopened occurrence saves the newly confirmed title and local date. The same row is revised, with no hard delete or second entitlement.

## Storage and recovery

Migration 009 creates two empty tables after a verified backup of an existing database. The complete v8 export includes both collections and enforces shared IDs, calendar rules and capacity limits. The SQLite unique constraint and foreign key protect identity and ownership. Ordinary mutations update only changed rows and the generation. A confirmed replacement uses the existing backup and atomic restore path. Older formats cannot remove routine history. See [the contract](../../contracts/README.md).

There are no notifications, streaks, prior-period backfills, automatic objectives or grants. A future link to an explicitly budgeted objective would require a separate decision about period identity, evidence, correction and reward limits.
