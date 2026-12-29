import type { Workspace } from "../platform/client";

export const constraintLimit = 2000;

export interface ContextSource {
  objectiveId: string;
  objective: string;
  actionId: string;
  revision: number;
  action: string;
  stop: string;
  checkpoints: { id: string; note: string; recordedAt: string }[];
  references: { id: string; label: string; location: string }[];
}

export interface ContextSelection {
  checkpointId: string | null;
  constraints: string;
  referenceIds: string[];
}

const labelOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

// Keep only the fields needed to choose, check and preview this objective.
export function contextSource(workspace: Workspace): ContextSource | null {
  const objectiveId = workspace.selected_objective_id;
  if (!objectiveId || !workspace.daily.objectives.some((row) => row.objective_id === objectiveId && row.status === "active")) return null;
  const objective = workspace.objectives.find((row) => row.id === objectiveId);
  const action = workspace.actions.find((row) => row.objective_id === objectiveId);
  if (!objective || !action) return null;

  const history = workspace.daily.checkpoints.filter((row) => row.objective_id === objectiveId);
  const superseded = new Set(history.map((row) => row.supersedes));
  return {
    objectiveId, objective: objective.title,
    actionId: action.id, revision: action.revision, action: action.description, stop: action.stop_condition,
    checkpoints: history.filter((row) => !superseded.has(row.id))
      .sort((a, b) => b.sequence - a.sequence).slice(0, 20)
      .map(({ id, note, recorded_at }) => ({ id, note, recordedAt: recorded_at })),
    references: workspace.flow.references.filter((row) => row.objective_id === objectiveId)
      .map(({ id, label, location }) => ({ id, label, location }))
      .sort((a, b) => labelOrder.compare(a.label, b.label) || a.id.localeCompare(b.id, "en")),
  };
}

// Indent every line of user text so embedded headings remain part of its value.
function lines(text: string, indent = "  ") {
  if (!text.trim() || /[\0\uD800-\uDFFF]/u.test(text)) throw new Error("Check the selected text for empty or invalid characters.");
  return text.replace(/\r\n?|[\n\u0085\u2028\u2029]/g, "\n" + indent);
}

export function contextText(source: ContextSource, selection: ContextSelection): string {
  const sections: string[] = [];
  function section(title: string, value: string) {
    sections.push(title + "\n  " + lines(value));
  }
  section("Objective", source.objective);
  section("Current action", source.action);
  section("Stop condition", source.stop);
  if (selection.checkpointId !== null) {
    const checkpoint = source.checkpoints.find((row) => row.id === selection.checkpointId);
    if (!checkpoint) throw new Error("Choose an available checkpoint.");
    section("Recent checkpoint", checkpoint.note);
  }
  const constraints = selection.constraints.replace(/\r\n?/g, "\n");
  if ([...constraints].length > constraintLimit) throw new Error("Keep constraints within 2,000 characters.");
  if (constraints.trim()) section("Constraints", constraints);

  const ids = new Set(selection.referenceIds);
  const references = source.references.filter((row) => ids.has(row.id));
  if (ids.size !== selection.referenceIds.length || references.length !== ids.size) {
    throw new Error("Choose each available reference at most once.");
  }
  if (references.length) {
    const items = references.map((row) => "  - " + lines(row.label, "    ") + "\n    " + lines(row.location, "    "));
    sections.push("References\n" + items.join("\n"));
  }
  return sections.join("\n\n");
}
