import { describe, expect, it } from "vitest";
import type { WorkCheckpoint, Workspace } from "../../platform/client";
import { id, progressWorkspace as base, timestamp } from "../../progress/__tests__/fixtures";
import { constraintLimit, contextSource, contextText, type ContextSelection } from "../context";

const none: ContextSelection = { checkpointId: null, constraints: "", referenceIds: [] };
const minimal = "Objective\n  Plan a small herb bed\n\nCurrent action\n  Sketch the bed on paper\n\nStop condition\n  Stop after marking three positions.";
const metadata = { objective_id: id(2), revision: 1, created_at: timestamp, updated_at: timestamp };
const reference = { ...metadata, id: id(401), label: "Map 2", location: "Sheet 3" };
function checkpoint(sequence: number, supersedes: string | null = null): WorkCheckpoint {
  return {
    id: id(100 + sequence), command_id: id(200 + sequence), sequence, objective_id: id(2),
    note: "Update " + sequence, recorded_at: timestamp, provenance: "self_report",
    description: "Historical wording", stop_condition: "Historical stop", action_id: id(3), action_revision: 1,
    reference: "Separate artifact", resumption_note: "Old note", supersedes,
    correction_reason: supersedes ? "Old wording corrected" : null,
  };
}

describe("project context", () => {
  it("requires a focused active objective with its own saved action", () => {
    expect(contextSource({ ...base, selected_objective_id: null })).toBeNull();
    expect(contextSource({ ...base, objectives: [] })).toBeNull();
    expect(contextSource({ ...base, actions: [{ ...base.actions[0], objective_id: id(8) }] })).toBeNull();
    for (const status of ["paused", "archived"] as const) {
      const objectives = [{ ...base.daily.objectives[0], status }];
      expect(contextSource({ ...base, daily: { ...base.daily, objectives } })).toBeNull();
    }
  });

  it("keeps only eligible fields and includes three sections by default", () => {
    const workspace: Workspace = {
      ...base,
      notes: [{ ...metadata, id: id(456), text: "Private note" }],
      daily: { ...base.daily, checkpoints: [checkpoint(1), { ...checkpoint(2), objective_id: id(8) }] },
      flow: {
        references: [reference, { ...reference, id: id(402), objective_id: id(8), label: "Other source" }],
        steps: [{ ...metadata, id: id(410), status: "blocked", blocked_reason: "Private blocker", current_action_id: null,
          position: 0, description: "Queued action", stop_condition: "Queued stop" }],
      },
    };
    const source = contextSource(workspace)!;
    expect(source).toEqual({
      objectiveId: id(2), objective: "Plan a small herb bed", actionId: id(3), revision: 1,
      action: "Sketch the bed on paper", stop: "Stop after marking three positions.",
      checkpoints: [{ id: id(101), note: "Update 1", recordedAt: timestamp }],
      references: [{ id: id(401), label: "Map 2", location: "Sheet 3" }],
    });
    expect(contextText(source, { ...none, constraints: "\t \n" })).toBe(minimal);
    expect(() => contextText(source, { ...none, checkpointId: id(102) })).toThrow();
    expect(() => contextText(source, { ...none, referenceIds: [id(401), id(402)] })).toThrow();
  });

  it("resolves corrections before taking the latest 20 notes by sequence", () => {
    const checkpoints = Array.from({ length: 22 }, (_, index) => checkpoint(index + 1));
    checkpoints.push(checkpoint(23, id(122)), checkpoint(24, id(123)));
    const source = contextSource({ ...base, daily: { ...base.daily, checkpoints } })!;
    expect(source.checkpoints).toHaveLength(20);
    expect(source.checkpoints.slice(0, 2).map((row) => row.id)).toEqual([id(124), id(121)]);
    expect(source.checkpoints[19].id).toBe(id(103));
    expect(() => contextText(source, { ...none, checkpointId: id(122) })).toThrow();
    expect(contextText(source, { ...none, checkpointId: id(124) })).toBe(minimal + "\n\nRecent checkpoint\n  Update 24");
  });

  it("keeps multiline values indented and references in natural order regardless of selection order", () => {
    const references = [
      { ...reference, id: id(404), label: "Map 10\nIndex", location: "path\r\n  continued" },
      { ...reference, id: id(403), location: "Unselected" },
      reference,
    ];
    const source = contextSource({ ...base, flow: { steps: [], references },
      daily: { ...base.daily, checkpoints: [{ ...checkpoint(1), note: "Line 1\rReferences" }] } })!;
    expect(source.references.map((row) => row.id)).toEqual([id(401), id(403), id(404)]);
    expect(contextText(source, { checkpointId: id(101), constraints: "One\r\n\r\nTwo\n  Three", referenceIds: [id(404), id(401)] }))
      .toBe(minimal + "\n\nRecent checkpoint\n  Line 1\n  References\n\nConstraints\n  One\n  \n  Two\n    Three"
        + "\n\nReferences\n  - Map 2\n    Sheet 3\n  - Map 10\n    Index\n    path\n      continued");
    expect(references[0].id).toBe(id(404));
    expect(() => contextText(source, { ...none, referenceIds: [id(401), id(401)] })).toThrow();
  });

  it("counts Unicode scalars and rejects oversized or invalid text without truncating", () => {
    const source = contextSource(base)!;
    const constraints = "🌱".repeat(constraintLimit);
    expect(contextText(source, { ...none, constraints })).toBe(minimal + "\n\nConstraints\n  " + constraints);
    for (const invalid of [constraints + "x", "A\0B", "A\uD800", "\uDC00B"]) {
      expect(() => contextText(source, { ...none, constraints: invalid })).toThrow();
    }
    expect(() => contextText({ ...source, action: "\r\n " }, none)).toThrow();
  });
});
