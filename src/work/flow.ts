import type { QueuedStep, Workspace } from "../platform/client";

export function projectFlow(workspace: Workspace, objectiveId: string) {
  const steps = workspace.flow.steps.filter((step) => step.objective_id === objectiveId);
  return {
    action: workspace.actions.find((item) => item.objective_id === objectiveId),
    current: steps.find((step) => step.current_action_id !== null),
    queue: steps.filter((step): step is QueuedStep => step.position !== null).sort((a, b) => a.position - b.position),
    references: workspace.flow.references.filter((item) => item.objective_id === objectiveId),
  };
}

// A background refresh may advance the generation while an editor still holds
// the previous step. The saved action ID alone survives a switch, and a restore
// can carry different text at the same revision.
export function savedActionVersion(workspace: Workspace, objectiveId: string) {
  const action = workspace.actions.find((item) => item.objective_id === objectiveId);
  const current = workspace.flow.steps.find((step) => step.current_action_id === action?.id);
  return JSON.stringify([action, current?.id]);
}

export function savedWorkVersion(workspace: Workspace, objectiveId: string) {
  const note = workspace.notes.find((item) => item.objective_id === objectiveId);
  return JSON.stringify([savedActionVersion(workspace, objectiveId), note]);
}
