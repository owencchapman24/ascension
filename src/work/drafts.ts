import { useCallback, useEffect, useMemo, useState } from "react";
import type { Workspace } from "../platform/client";
import { savedActionVersion } from "./flow";

export const focused = (value: Workspace) => value.objectives.find(row => row.id === value.selected_objective_id);

// A restore can reuse a revision with different content. Clock ticks, cue
// delivery and cosmetic edits alone should leave the form usable.
function inputs(value: Workspace, panel: "progress" | "study") {
  const objective = focused(value);
  if (panel === "progress") {
    const { criteria, evidence, snapshots, acceptances, registry_revision } = value.progress;
    return [objective, registry_revision, criteria.filter(row => row.parent_id === objective?.id),
      evidence.filter(row => row.parent_id === objective?.id), snapshots.filter(row => row.parent_id === objective?.id),
      acceptances.filter(row => row.parent_id === objective?.id)];
  }
  const { epochs, manifests, opportunities, outcomes } = value.study;
  // The backend derives pending/missing from the current time. Recorded
  // observations and corrections are compared separately in outcomes.
  const plans = opportunities.map(({ outcome_state: _status, ...plan }) => plan);
  return [objective, objective && savedActionVersion(value, objective.id), epochs, manifests, plans, outcomes, value.progress.acceptances];
}

// Keep the original editor mounted while the rest of Work reflects live records.
export function usePanelDraft(workspace: Workspace | null, panel: "progress" | "study") {
  const [start, setStart] = useState<Workspace | null>(null);
  const onDirtyChange = useCallback((open: boolean) => {
    setStart(previous => open ? previous ?? workspace : null);
  }, [workspace]);
  const stale = useMemo(() => {
    if (!start || !workspace || start.generation === workspace.generation) return undefined;
    if (start.selected_objective_id !== workspace.selected_objective_id
      || JSON.stringify(inputs(start, panel)) !== JSON.stringify(inputs(workspace, panel))) return start;
  }, [start, workspace, panel]);
  return { dirty: !!start, onDirtyChange, stale };
}

export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [active]);
}

export function focusDraft(target: "work" | "world") {
  const field = target === "world" ? document.getElementById("layout-draft")
    : document.querySelector<HTMLElement>(
      ":is(.editor-panel, .progress-editor, .checkpoint-editor, .study-editor[data-active-draft=true]) :is(input, textarea, select):not(:disabled), #small-action:not(:disabled), #review-reject-reason:not(:disabled)",
    );
  if (!field) return;
  for (let node = field.parentElement; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  if (field.closest("[hidden]")) {
    // The opportunity panel also controls visibility in its toggle handler.
    requestAnimationFrame(() => { if (field.isConnected && !field.closest("[hidden]")) field.focus(); });
  } else field.focus();
}
