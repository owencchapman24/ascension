import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../../platform/client";
import StudyPanel from "../StudyPanel";
import { E01_ACKNOWLEDGEMENTS } from "../StudySettings";
import { emptyStudy } from "../emptyStudy";
import { manifest, opportunity, studyWorkspace } from "./fixtures";

vi.mock("../../platform/client", async (load) => ({
  ...await load<typeof api>(), recordStudyExposure: vi.fn(), transitionStudy: vi.fn(),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

const draftField = () => document.querySelector(".study-editor[data-active-draft=true] :is(input,textarea,select):not(:disabled)");
const button = (name: string) => screen.getByRole("button", { name });
const refreshed = { ...studyWorkspace, generation: "updated", study: emptyStudy };

async function open(workspace: api.Workspace = studyWorkspace, layoutDirty = false) {
  const user = userEvent.setup({ delay: null });
  const dirty = vi.fn();
  const mutate = vi.fn(async (task: () => Promise<api.Workspace>) => { await task(); return true; });
  const panel = (latest: api.Workspace, layout: boolean, stale: boolean) => <StudyPanel workspace={latest} objective={workspace.objectives[0]}
    busy={false} onMutation={mutate} onDirtyChange={dirty} draftWorkspace={stale ? workspace : undefined} layoutDirty={layout} />;
  const { rerender } = render(panel(workspace, layoutDirty, false));
  await user.click(screen.getByText(/Work opportunities/));
  return { user, dirty, mutate, stale: (latest: api.Workspace = refreshed) => rerender(panel(latest, layoutDirty, true)),
    resolveLayout: () => rerender(panel(workspace, false, false)) };
}

describe("study draft boundaries", () => {
  it("tracks date-only schedule edits and prevents competing drafts until discard", async () => {
    const { user, dirty, mutate, stale } = await open();
    await user.click(screen.getByText("Schedules and optional studies"));
    const date = screen.getByLabelText("Effective from (local time)");
    const original = (date as HTMLInputElement).value;
    fireEvent.change(date, { target: { value: "2026-01-02T12:00" } });
    expect(dirty).toHaveBeenLastCalledWith(true);
    expect(draftField()).toBe(screen.getByLabelText("Schedule label"));
    expect(button("Review E00 lifecycle")).toBeDisabled();
    expect(button("Configure E00")).toBeDisabled();
    expect(button("Plan an opportunity")).toBeDisabled();
    await user.type(screen.getByLabelText("Schedule label"), "Morning");
    stale();
    expect(button("Save schedule epoch")).toBeDisabled();
    fireEvent.submit(date.closest("form")!);
    expect(mutate).not.toHaveBeenCalled();
    await user.click(button("Discard schedule draft"));
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(date).toHaveValue(original);
    expect(screen.getByLabelText("Schedule label")).toHaveValue("");
    expect(screen.getByLabelText("Schedule label")).toHaveFocus();
  });

  it("protects a configuration choice and a lifecycle decision through a refresh", async () => {
    const { user, dirty, stale, mutate } = await open();
    await user.click(screen.getByText("Schedules and optional studies"));
    await user.selectOptions(screen.getByLabelText("Phase"), "e01");
    expect(dirty).toHaveBeenLastCalledWith(true);
    expect(draftField()).toBe(screen.getByLabelText("Study schedule epoch"));
    expect(screen.getByLabelText("Schedule label")).toBeDisabled();
    expect(button("Review E00 lifecycle")).toBeDisabled();
    await user.click(button("Discard configuration draft"));
    expect(screen.getByLabelText("Phase")).toHaveValue("e00");
    await user.click(button("Review E00 lifecycle"));
    expect(draftField()).toBe(screen.getByLabelText(/Feasibility assessment or decision/));
    await user.type(screen.getByLabelText(/Feasibility assessment or decision/), "Decision note");
    stale();
    expect(draftField()).toHaveValue("Decision note");
    expect(button("Pause new assignment")).toBeDisabled();
    expect(button("Leave this study")).toBeDisabled();
    await user.click(button("Discard lifecycle draft"));
    expect(mutate).not.toHaveBeenCalled();
    expect(dirty).toHaveBeenLastCalledWith(false);
  });

  it.each([
    ["Plan an opportunity", "What observable first action will count as a meaningful start?", "Confirm opportunity", "Discard opportunity draft"],
    ["Record outcome", "Short factual note (optional)", "Save observation", "Discard observation draft"],
    ["Optional weekly reflection", "Short factual note", "Save optional context", "Discard context draft"],
  ])("keeps %s available for copying while the saved workspace changes", async (start, label, save, discard) => {
    const { user, stale, mutate, dirty } = await open();
    if (start === "Record outcome") await user.click(screen.getByText(/Opportunity history/));
    await user.click(button(start));
    const input = screen.getByLabelText(label);
    await user.clear(input);
    await user.type(input, "Unsaved draft");
    stale();
    expect(screen.getByLabelText(label)).toHaveValue("Unsaved draft");
    expect(input).toBeEnabled();
    expect(button(save)).toBeDisabled();
    fireEvent.submit(input.closest("form")!);
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByText(/Opportunity history/)).toHaveTextContent("0 planned");
    await user.click(button(discard));
    expect(dirty).toHaveBeenLastCalledWith(false);
  });

  it("uses the live cue and generation while retaining the estimate's original opportunity", async () => {
    let intersect: IntersectionObserverCallback = () => {};
    vi.stubGlobal("IntersectionObserver", class { constructor(callback: IntersectionObserverCallback) { intersect = callback; } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 600, 300));
    const { user, stale } = await open();
    await user.click(button("Optional time estimate"));
    await user.selectOptions(screen.getByLabelText("Related opportunity (optional)"), opportunity.id);
    const current = { ...opportunity, id: "live", cue_at: new Date(Date.now() - 5000).toISOString(), meaningful_start: "Live cue" };
    stale({ ...refreshed, study: { ...emptyStudy, opportunities: [current] } });
    expect(screen.getByText("Live cue")).toBeVisible();
    expect(screen.getByLabelText("Related opportunity (optional)")).toHaveValue(opportunity.id);
    expect(button("Save optional context")).toBeDisabled();
    await act(async () => intersect([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    await waitFor(() => expect(api.recordStudyExposure).toHaveBeenCalledWith(expect.objectContaining({
      kind: "cue_delivered", expected_generation: refreshed.generation, opportunity_id: current.id,
    })));
  });

  it.each([["e00", "configured"], ["e00", "paused"], ["e01", "ready"], ["e01", "paused"]] as const)(
    "holds %s activation from %s until a World draft is resolved", async (phase, status) => {
      const { user, resolveLayout } = await open({ ...studyWorkspace, study: {
        ...studyWorkspace.study, manifests: [{ ...manifest, phase, status }],
      } }, true);
      await user.click(screen.getByText("Schedules and optional studies"));
      await user.click(button("Review " + phase.toUpperCase() + " lifecycle"));
      if (phase === "e01") {
        await user.type(screen.getByLabelText("E00 feasibility assessment and protocol decision"), "Synthetic assessment");
        for (const [, label] of E01_ACKNOWLEDGEMENTS) await user.click(screen.getByLabelText(label));
      }
      const activate = button(phase === "e00" ? "Begin E00 feasibility logging" : "Activate E01 with owner approval");
      expect(activate).toBeDisabled();
      expect(button("Leave this study")).toBeEnabled();
      expect(screen.getByText(/layout in World/)).toBeVisible();
      resolveLayout();
      expect(activate).toBeEnabled();
      expect(api.transitionStudy).not.toHaveBeenCalled();
      await user.click(activate);
      expect(api.transitionStudy).toHaveBeenCalledWith(expect.objectContaining({ status: "active" }));
    });
});
