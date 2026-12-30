import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { version } from "../../package.json";
import * as api from "../platform/client";
import type { ImportPreview, Workspace } from "../platform/client";
import { emptyProgress, progressWorkspace } from "../progress/__tests__/fixtures";
import { emptyStudy } from "../study/emptyStudy";
import { epoch as studyEpoch, manifest as studyManifest, opportunity as studyOpportunity } from "../study/__tests__/fixtures";
import { commandResult, fundedWorld, queuedWorld, validPreview, world } from "../world/__tests__/fixtures";

vi.mock("../platform/client", async (importOriginal) => {
  const original = await importOriginal<typeof api>();
  return { ...original, saveSteward: vi.fn(), loadWorkspace: vi.fn(), backupStatus: vi.fn().mockResolvedValue({state: "ready", latest_successful_day: "2026-10-21", snapshot_count: 1, warning: null}), retryBackup: vi.fn(), previewRecovery: vi.fn(), exportRecovery: vi.fn(), setObjectiveStatus: vi.fn(), reorderObjectives: vi.fn(), recordCheckpoint: vi.fn(), loadWorld: vi.fn(), previewWorld: vi.fn(), worldCommand: vi.fn(), createProject: vi.fn(), updateProject: vi.fn(), createObjective: vi.fn(), updateObjective: vi.fn(), selectObjective: vi.fn(), saveWork: vi.fn(), exportWorkspace: vi.fn(), previewImport: vi.fn(), restoreImport: vi.fn(), saveCriterion: vi.fn(), lockCriterion: vi.fn(), recordEvidence: vi.fn(), reviewProgress: vi.fn(), acceptProgress: vi.fn(), correctAcceptance: vi.fn(), rejectReview: vi.fn() };
});

const projectId = "00000000-0000-4000-8000-000000000001";
const objectiveId = "00000000-0000-4000-8000-000000000002";
const secondId = "00000000-0000-4000-8000-000000000005";
const generation = "00000000-0000-4000-8000-000000000010";
const metadata = { revision: 1, created_at: "2026-10-16T12:00:00.000Z", updated_at: "2026-10-16T12:00:00.000Z" };
const saved: Workspace = {
  inbox: { captures: [], commands: [] },
  flow: { steps: [], references: [] },
  routines: { definitions: [], occurrences: [] },
  identity: { steward: null },
  daily: { objectives: [{ objective_id: objectiveId, status: "active", priority: 0, revision: 1, updated_at: metadata.updated_at }, { objective_id: secondId, status: "active", priority: 1, revision: 1, updated_at: metadata.updated_at }], checkpoints: [], commands: [] },
  world: { chapter: null, spending: [], commands: [] },
  study: emptyStudy,
  generation, selected_objective_id: objectiveId,
  projects: [{ ...metadata, id: projectId, title: "Sample garden" }],
  objectives: [{ ...metadata, id: objectiveId, project_id: projectId, title: "Plan a small herb bed", criterion: "A diagram names three herbs and their positions." }, { ...metadata, id: secondId, project_id: projectId, title: "List supplies", criterion: "A list includes soil and containers." }],
  actions: [{ ...metadata, id: "00000000-0000-4000-8000-000000000003", objective_id: objectiveId, description: "Sketch the bed on paper", stop_condition: "Stop after marking three planting spots." }],
  notes: [{ ...metadata, id: "00000000-0000-4000-8000-000000000004", objective_id: objectiveId, text: "Compare the sunny corner next time." }],
  progress: emptyProgress,
};
const progressCounts = { criteria: 1, evidence: 2, snapshots: 1, acceptances: 1, corrections: 0, grants: 1, ledger: 1, commands: 1, wallet_bc: 4, opportunities: 0, assignments: 0, outcome_events: 0, study_manifests: 0, schedule_epochs: 0, exposures: 0, burdens: 0, reflections: 0, world_commands: 0, world_spends: 0, world_buildings: 0, world_reserved_bc: 0, world_spent_bc: 0, world_funded_sites: 0, world_endings: 0, objective_planning: 2, checkpoints: 0, checkpoint_commands: 0, captures: 0, capture_commands: 0, flow_steps: 0, flow_references: 0, routine_definitions: 0, routine_occurrences: 0, stewards: 0 };
const incoming: ImportPreview = { token: "00000000-0000-4000-8000-000000000020", generation, file_name: "sample-records.json", schema_version: 2,
  warning: "Complete replacement includes accepted progress and reward history.", current_counts: { projects: 1, objectives: 2, actions: 1, notes: 1, ...progressCounts }, incoming_counts: { projects: 2, objectives: 3, actions: 2, notes: 0, ...progressCounts, wallet_bc: 2 } };

async function ready() { render(<App />); await screen.findByRole("heading", { name: "Work" }); }
async function editAction(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Edit next action and note" }));
  return screen.getByLabelText("Next action: what will you do?");
}

describe("Work", () => {
  beforeEach(() => { vi.resetAllMocks(); vi.mocked(api.backupStatus).mockResolvedValue({state: "ready", latest_successful_day: "2026-10-21", snapshot_count: 1, warning: null}); vi.mocked(api.loadWorkspace).mockResolvedValue(structuredClone(saved)); });
  afterEach(cleanup);
  it.each(["focus", "archive"] as const)("retains the original checkpoint through a concurrent %s change while checking saved history", async (change) => {
    const fresh: Workspace = { ...saved, generation: "00000000-0000-4000-8000-000000000091", selected_objective_id: secondId,
      daily: { ...saved.daily, objectives: saved.daily.objectives.map((item) => item.objective_id === objectiveId && change === "archive" ? { ...item, status: "archived" } : item) } };
    vi.mocked(api.recordCheckpoint).mockRejectedValueOnce({ code: "conflict", message: "Saved records changed." }).mockImplementation(async (input) => ({ workspace: fresh, checkpoint: {
      id: "00000000-0000-4000-8000-000000000092", command_id: input.command_id, sequence: 1, objective_id: input.objective_id, note: input.note, reference: input.reference,
      provenance: "self_report", recorded_at: metadata.updated_at, action_id: saved.actions[0].id, action_revision: 1, description: input.description, stop_condition: input.stop_condition,
      resumption_note: input.resumption_note, supersedes: input.supersedes, correction_reason: input.correction_reason,
    } }));
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "Save where I stopped" })); await user.type(screen.getByLabelText("What changed?"), "Keep the original objective account");
    await user.click(screen.getByRole("button", { name: "Save checkpoint" })); vi.mocked(api.loadWorkspace).mockResolvedValue(fresh);
    await user.click(screen.getByRole("button", { name: "Check saved history and keep draft" }));
    expect(screen.getByLabelText("What changed?")).toHaveValue("Keep the original objective account"); expect(screen.getByText(/Your unsaved work still belongs to/)).toHaveTextContent("Saved focus has changed to List supplies");
    expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId); expect(screen.getByText(`Objective: ${saved.objectives[0].title}`)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Save checkpoint" }));
    expect(vi.mocked(api.recordCheckpoint).mock.calls[1][0]).toMatchObject({ expected_generation: fresh.generation, objective_id: objectiveId, note: "Keep the original objective account" });
    expect(screen.queryByLabelText("What changed?")).not.toBeInTheDocument(); expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId); expect(api.selectObjective).not.toHaveBeenCalled();
  });
  it.each(["archived", "removed"] as const)("preserves a checkpoint draft when background refresh reports its objective %s", async (change) => {
    const initial: Workspace = { ...saved, study: { ...emptyStudy, opportunities: [{ ...studyOpportunity, cue_at: new Date(Date.now() + 3_600_000).toISOString(), manifest_id: null }] } };
    vi.mocked(api.loadWorkspace).mockResolvedValue(initial);
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "Save where I stopped" })); await user.type(screen.getByLabelText("What changed?"), "Keep this draft through refresh");
    const fresh: Workspace = { ...initial, generation: "00000000-0000-4000-8000-000000000093", selected_objective_id: secondId,
      objectives: change === "removed" ? [saved.objectives[1]] : saved.objectives,
      daily: { ...saved.daily, objectives: change === "removed" ? [saved.daily.objectives[1]] : saved.daily.objectives.map((item) => item.objective_id === objectiveId ? { ...item, status: "archived" } : item) } };
    vi.mocked(api.loadWorkspace).mockResolvedValue(fresh); await act(async () => { window.dispatchEvent(new Event("focus")); });
    await screen.findByText(/Your unsaved work still belongs to/); expect(screen.getByLabelText("What changed?")).toHaveValue("Keep this draft through refresh"); expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId);
    if (change === "removed") { expect(screen.getByText(/That objective is no longer/)).toBeVisible(); expect(screen.getByRole("button", { name: "Save checkpoint" })).toBeDisabled(); }
    await user.click(screen.getByRole("button", { name: "Discard checkpoint draft" })); expect(screen.queryByLabelText("What changed?")).not.toBeInTheDocument(); expect(api.recordCheckpoint).not.toHaveBeenCalled(); expect(api.selectObjective).not.toHaveBeenCalled();
  });
  it("keeps an unconfirmed checkpoint copyable and explicitly discardable if refreshed records removed its objective", async () => {
    vi.mocked(api.recordCheckpoint).mockRejectedValue(new Error("Response unavailable"));
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "Save where I stopped" })); await user.type(screen.getByLabelText("What changed?"), "Retain this unconfirmed account"); await user.click(screen.getByRole("button", { name: "Save checkpoint" }));
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...saved, selected_objective_id: secondId, objectives: [saved.objectives[1]], daily: { ...saved.daily, objectives: [saved.daily.objectives[1]] } });
    await user.click(screen.getByRole("button", { name: "Check saved history and keep draft" }));
    const draft = screen.getByLabelText("What changed?"); expect(draft).toHaveValue("Retain this unconfirmed account"); expect(draft).toBeEnabled(); expect(draft).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Retry same checkpoint" })).toBeDisabled(); await user.click(screen.getByRole("button", { name: "Discard checkpoint draft" })); expect(screen.queryByLabelText("What changed?")).not.toBeInTheDocument(); expect(api.recordCheckpoint).toHaveBeenCalledTimes(1);
  });
  it.each(["paused", "archived"] as const)("restores keyboard focus after the last active objective becomes %s and is restored", async (status) => {
    const initial: Workspace = { ...saved, objectives: [saved.objectives[0]], daily: { ...saved.daily, objectives: [saved.daily.objectives[0]] } };
    const inactive: Workspace = { ...initial, selected_objective_id: null, daily: { ...initial.daily, objectives: [{ ...initial.daily.objectives[0], status }] } };
    vi.mocked(api.loadWorkspace).mockResolvedValue(initial); vi.mocked(api.setObjectiveStatus).mockResolvedValueOnce(inactive).mockResolvedValueOnce({ ...initial, selected_objective_id: null });
    const user = userEvent.setup(); await ready(); await user.click(screen.getByText("Manage objectives and priority"));
    screen.getByRole("button", { name: `${status === "paused" ? "Pause" : "Archive"} ${saved.objectives[0].title}` }).focus(); await user.keyboard("{Enter}");
    expect(await screen.findByText(/No active objective is focused/)).toBeVisible(); if (status === "paused") expect(screen.getByText(/Objective paused. No active priority remains/)).toBeVisible();
    await waitFor(() => expect(document.getElementById(`priority-${objectiveId}`)).toHaveFocus()); await user.tab();
    expect(screen.getByRole("button", { name: `${status === "paused" ? "Reactivate" : "Restore"} ${saved.objectives[0].title}` })).toHaveFocus(); await user.keyboard("{Enter}");
    await waitFor(() => expect(document.getElementById(`priority-${objectiveId}`)).toHaveFocus()); expect(api.setObjectiveStatus).toHaveBeenLastCalledWith(expect.objectContaining({ objective_id: objectiveId, status: "active" }));
  });
  it("shows the latest confirmed checkpoint time even when the saved action did not change", async () => {
    const recorded_at = "2026-10-21T18:00:00.000Z";
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...saved, daily: { ...saved.daily, checkpoints: [{ id: "checkpoint", command_id: "command", sequence: 1, objective_id: objectiveId, note: "Confirmed the same next step.", reference: null, provenance: "self_report", recorded_at, action_id: saved.actions[0].id, action_revision: 1, description: saved.actions[0].description, stop_condition: saved.actions[0].stop_condition, resumption_note: saved.notes[0].text, supersedes: null, correction_reason: null }] } });
    await ready(); expect(document.querySelector(".last-confirmed time")).toHaveAttribute("datetime", recorded_at);
  });
  it("guards a checkpoint draft before recovery replacement and retains it after cancelling", async () => {
    vi.mocked(api.previewRecovery).mockResolvedValue(incoming);
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "Save where I stopped" })); await user.type(screen.getByLabelText("What changed?"), "Keep my local stopping note");
    await user.click(screen.getByRole("button", { name: "Preview recovery" })); await user.click(await screen.findByRole("button", { name: "Replace local records" }));
    expect(screen.getByRole("dialog", { name: "Keep your unsaved draft?" })).toBeVisible(); expect(api.restoreImport).not.toHaveBeenCalled(); await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("What changed?")).toHaveValue("Keep my local stopping note"); await waitFor(() => expect(screen.getByLabelText("What changed?")).toHaveFocus());
  });
  it.each(["saved", "cancelled"] as const)("keeps failed-load recovery controls usable after a %s recovery export", async (result) => {
    vi.mocked(api.loadWorkspace).mockRejectedValueOnce({ code: "storage_error", message: "Could not open local records." }).mockResolvedValue(saved);
    let finishExport!: (value: api.ExportResult | null) => void;
    vi.mocked(api.exportRecovery).mockReturnValue(new Promise((resolve) => { finishExport = resolve; }));
    const user = userEvent.setup(); render(<App />); await screen.findByRole("alert"); await user.click(screen.getByRole("button", { name: "Export recovery copy" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Could not open local records.");
    expect(screen.getByRole("button", { name: "Retry connection" })).toBeDisabled(); expect(screen.getByRole("button", { name: "Export recovery copy" })).toBeDisabled();
    await act(async () => finishExport(result === "saved" ? { file_name: "synthetic-recovery.json" } : null));
    expect(api.exportRecovery).toHaveBeenCalledTimes(1); expect(api.restoreImport).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not open local records."); expect(screen.getByRole("button", { name: "Export recovery copy" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Retry connection" })).toBeEnabled();
    if (result === "saved") expect(screen.getByRole("status")).toHaveTextContent("synthetic-recovery.json"); else expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry connection" })); await screen.findByRole("heading", { name: "Sketch the bed on paper" });
    expect(api.loadWorkspace).toHaveBeenCalledTimes(2); expect(screen.queryByRole("alert")).not.toBeInTheDocument(); expect(screen.queryByRole("button", { name: "Retry connection" })).not.toBeInTheDocument();
  });

  describe("draft safety", () => {
    const withCue: Workspace = { ...saved, progress: progressWorkspace.progress, study: {
      ...emptyStudy, epochs: [studyEpoch], opportunities: [{ ...studyOpportunity, cue_at: new Date(Date.now() + 3_600_000).toISOString(), manifest_id: null }],
    } };
    const button = (name: string) => screen.getByRole("button", { name });
    const unload = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const user = () => userEvent.setup({ delay: null });

    it("reports both drafts before reloading and can return to each without changing saved records", async () => {
      vi.mocked(api.loadWorld).mockResolvedValue(fundedWorld);
      vi.mocked(api.previewWorld).mockResolvedValue(validPreview);
      const u = user(); await ready();
      expect(unload()).toBe(true);
      const field = await editAction(u);
      await u.type(field, " unfinished");
      expect(unload()).toBe(false);
      await u.click(button("World"));
      await u.click(await screen.findByRole("button", { name: "Reconfigure" }));
      await u.click(button("Remove Survey Lodge 1"));
      await u.click(button("Reload saved records"));
      const guard = screen.getByRole("dialog", { name: "Keep your unsaved drafts?" });
      expect(guard).toHaveTextContent(/next action and note/i);
      expect(guard).toHaveTextContent(/layout/i);
      await u.keyboard("{Escape}");
      await u.click(button("Resume Work draft"));
      await waitFor(() => expect(field).toHaveFocus());
      expect(field).toHaveValue("Sketch the bed on paper unfinished");
      await u.click(button("Resume layout draft"));
      await waitFor(() => expect(document.getElementById("layout-draft")).toHaveFocus());
      await u.click(button("Reload saved records"));
      await u.click(button("Discard drafts and continue"));
      await screen.findByText("Saved records reloaded.");
      expect(unload()).toBe(true);
      expect(screen.queryByRole("button", { name: /Resume .+ draft/ })).toBeNull();
      expect(api.worldCommand).not.toHaveBeenCalled();
      expect(api.saveWork).not.toHaveBeenCalled();
    });

    it("keeps a smaller entry visible until use or cancellation and clears cancelled text", async () => {
      const u = user(); await ready();
      await u.click(screen.getByText("Need a different way to start?"));
      await u.click(button("Make the entry smaller"));
      await u.type(screen.getByLabelText("Small action"), "Still deciding");
      for (const name of ["Resume work", "Choose another priority", "Rest or step away"]) {
        await u.click(button(name));
        expect(screen.getByLabelText("Small action")).toHaveValue("Still deciding");
        expect(button("Save where I stopped")).toBeDisabled();
        expect(unload()).toBe(false);
      }
      await u.click(screen.getByText("Need a different way to start?"));
      await u.click(button("Resume Work draft"));
      await waitFor(() => expect(screen.getByLabelText("Small action")).toHaveFocus());
      await u.click(button("Cancel smaller entry"));
      expect(unload()).toBe(true);
      expect(button("Rest or step away")).toBeEnabled();
      await u.click(button("Make the entry smaller"));
      expect(screen.getByLabelText("Small action")).toHaveValue("");
    });

    it("reopens a collapsed opportunity and focuses its original text", async () => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      const u = user(); await ready();
      await u.click(screen.getByText(/Work opportunities/));
      await u.click(button("Plan an opportunity"));
      const field = screen.getByLabelText("What observable first action will count as a meaningful start?");
      await u.type(field, " draft");
      await u.click(screen.getByText(/Work opportunities/));
      await waitFor(() => expect(field).not.toBeVisible());
      await u.click(button("Resume Work draft"));
      await waitFor(() => expect(field).toHaveFocus());
      expect(field).toBeVisible();
    });

    it("withholds a layout when another window starts a study and restores the draft after pause", async () => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      vi.mocked(api.loadWorld).mockResolvedValue(fundedWorld);
      vi.mocked(api.previewWorld).mockResolvedValue(validPreview);
      const u = user(); await ready();
      await u.click(button("World"));
      await u.click(await screen.findByRole("button", { name: "Reconfigure" }));
      await u.click(button("Remove Survey Lodge 1"));
      expect(button("Resume layout draft")).toBeVisible();
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "active", study: { ...withCue.study, manifests: [studyManifest] } });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(screen.getByText(/Strategic World is withheld/)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Resume layout draft" })).toBeNull();
      expect(document.getElementById("layout-draft")).toBeNull();
      expect(unload()).toBe(false);
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "paused" });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(button("Resume layout draft")).toBeVisible();
      expect(document.getElementById("layout-draft")).toBeVisible();
      expect(api.worldCommand).not.toHaveBeenCalled();
    });

    it("reopens collapsed progress details and returns focus to the draft", async () => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      const u = user(); await ready();
      await u.click(screen.getByText("Progress and evidence"));
      await u.click(button("Record evidence"));
      const field = screen.getByLabelText("What happened or was observed?");
      await u.type(field, "Keep these observations");
      await u.click(screen.getByText("Progress and evidence"));
      expect(field).not.toBeVisible();
      await u.click(button("Resume Work draft"));
      await waitFor(() => expect(screen.getByLabelText("Evidence source")).toHaveFocus());
      expect(field).toBeVisible();
      expect(field).toHaveValue("Keep these observations");
      expect(api.recordEvidence).not.toHaveBeenCalled();
    });

    it.each(["progress", "opportunity"])("keeps the original %s draft when a background read changes focus", async (kind) => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      const u = user(); await ready();
      const progress = kind === "progress";
      await u.click(screen.getByText(progress ? "Progress and evidence" : /Work opportunities/));
      await u.click(button(progress ? "Record evidence" : "Plan an opportunity"));
      const label = progress ? "What happened or was observed?" : "What observable first action will count as a meaningful start?";
      const input = screen.getByLabelText(label);
      await u.clear(input);
      await u.type(input, "Belongs to the original goal");
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "next", selected_objective_id: secondId });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId);
      expect(screen.getByLabelText(label)).toHaveValue("Belongs to the original goal");
      expect(screen.getByText(/This draft uses earlier records/)).toHaveTextContent(withCue.objectives[0].title);
      expect(button(progress ? "Save evidence" : "Confirm opportunity")).toBeDisabled();
      await u.click(button(progress ? "Discard progress draft" : "Discard opportunity draft"));
      expect(screen.queryByLabelText(label)).toBeNull();
      expect(button("Inbox")).toBeEnabled();
      expect(unload()).toBe(true);
    });

    it("checks a conflict without losing the draft and retries only on an explicit save", async () => {
      const u = user(); await ready();
      vi.mocked(api.saveWork).mockRejectedValueOnce({ code: "conflict", message: "Records changed." })
        .mockResolvedValueOnce({ ...saved, generation: "done" });
      const field = await editAction(u);
      await u.type(field, " edited");
      await u.click(button("Save next action and note"));
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...saved, generation: "newer" });
      await u.click(button("Check saved version"));
      await waitFor(() => expect(field).toHaveFocus());
      expect(api.saveWork).toHaveBeenCalledTimes(1);
      expect(field).toHaveValue("Sketch the bed on paper edited");
      await u.click(button("Save next action and note"));
      expect(api.saveWork).toHaveBeenLastCalledWith(expect.objectContaining({ expected_generation: "newer", description: "Sketch the bed on paper edited" }));
      await screen.findByText("Next action and note saved on this device.");
      expect(unload()).toBe(true);
    });

    it.each(["project", "objective"])("blocks overwriting a changed %s even if a refresh reuses its revision", async kind => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      const u = user(); await ready();
      await u.click(button("Edit " + kind));
      const field = screen.getByLabelText(kind === "project" ? "Project name" : "Bounded objective");
      await u.clear(field); await u.type(field, "Local draft");
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "newer",
        projects: [{ ...saved.projects[0], title: "Changed project" }],
        objectives: [{ ...saved.objectives[0], title: "Changed objective" }, saved.objectives[1]],
      });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(field).toHaveValue("Local draft");
      expect(button("Save " + kind)).toBeDisabled();
      expect(screen.getByRole("alert")).toHaveTextContent("changed while you were editing");
      await u.keyboard("{Enter}");
      expect(api.updateProject).not.toHaveBeenCalled();
      expect(api.updateObjective).not.toHaveBeenCalled();
    });

    it("keeps the study gate when an earlier World command replies after a workspace refresh", async () => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      vi.mocked(api.loadWorld).mockResolvedValue({ ...world, chapter: null });
      let finish!: (value: Awaited<ReturnType<typeof api.worldCommand>>) => void;
      vi.mocked(api.worldCommand).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
      const u = user(); await ready();
      await u.click(button("World"));
      await u.click(await screen.findByRole("button", { name: "Enter River Reach" }));
      expect(api.worldCommand).toHaveBeenCalledOnce();
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "active",
        study: { ...withCue.study, manifests: [studyManifest] } });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(screen.getByText(/Strategic World is withheld/)).toBeVisible();
      await act(async () => finish({ workspace: withCue, result: commandResult }));
      expect(screen.getByText(/Strategic World is withheld/)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Enter River Reach" })).toBeNull();
    });

    it("allows an opportunity draft across a clock-only expiry but blocks a changed opportunity", async () => {
      const opportunity = { ...withCue.study.opportunities[0], outcome_state: "pending" as const };
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, study: { ...withCue.study, opportunities: [opportunity] } });
      const u = user(); await ready();
      await u.click(screen.getByText(/Work opportunities/));
      await u.click(button("Plan an opportunity"));
      const field = screen.getByLabelText("What observable first action will count as a meaningful start?");
      await u.clear(field);
      await u.type(field, "Draft for a later window");
      const expired = { ...opportunity, outcome_state: "missing" as const };
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "later",
        study: { ...withCue.study, opportunities: [expired] } });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(button("Confirm opportunity")).toBeEnabled();
      expect(screen.queryByText(/This draft uses earlier records/)).toBeNull();
      vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withCue, generation: "changed",
        study: { ...withCue.study, opportunities: [{ ...expired, meaningful_start: "Updated first action" }] } });
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      expect(button("Confirm opportunity")).toBeDisabled();
      expect(field).toHaveValue("Draft for a later window");
    });

    it("refreshes at cue time when an export superseded the previous scheduled read", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      try {
        const upcoming = { ...withCue, study: { ...withCue.study, opportunities: [
          { ...withCue.study.opportunities[0], cue_at: new Date(Date.now() + 61_000).toISOString() },
        ] } };
        vi.mocked(api.loadWorkspace).mockImplementation(async () => structuredClone(upcoming));
        vi.mocked(api.exportWorkspace).mockResolvedValue(null);
        await act(async () => { render(<App />); });
        let finish!: (value: Workspace) => void;
        vi.mocked(api.loadWorkspace).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        await act(async () => { await vi.advanceTimersByTimeAsync(1_200); });
        expect(api.loadWorkspace).toHaveBeenCalledTimes(2);
        await act(async () => { button("Export records").click(); });
        expect(api.exportWorkspace).toHaveBeenCalledOnce();
        await act(async () => finish({ ...upcoming, selected_objective_id: secondId }));
        expect(screen.getByLabelText("Parent objective")).toHaveValue(objectiveId);
        await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
        expect(api.loadWorkspace).toHaveBeenCalledTimes(3);
        expect(screen.getByText("Your planned work opportunity")).toBeVisible();
      } finally {
        cleanup();
        vi.useRealTimers();
      }
    });

    it("does not let an older background response hide a newer update", async () => {
      vi.mocked(api.loadWorkspace).mockResolvedValue(withCue);
      // Flush the initial workspace effect that subscribes to window focus.
      await act(async () => { render(<App />); });
      let finish!: (value: Workspace) => void;
      vi.mocked(api.loadWorkspace).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
        .mockResolvedValueOnce({ ...withCue, generation: "after", selected_objective_id: secondId });
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
        window.dispatchEvent(new Event("focus"));
      });
      expect(api.loadWorkspace).toHaveBeenCalledTimes(3);
      expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId);
      await act(async () => finish(withCue));
      expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId);
    });
  });

  it("keeps World unloaded on startup and preserves a Work draft across voluntary navigation", async () => {
    vi.mocked(api.loadWorld).mockResolvedValue({ ...world, chapter: null });
    const user = userEvent.setup(); await ready(); expect(api.loadWorld).not.toHaveBeenCalled();
    const input = await editAction(user); await user.type(input, " keep my draft");
    await user.click(screen.getByRole("button", { name: "World" }));
    await screen.findByRole("button", { name: "Enter River Reach" }); expect(api.worldCommand).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Work" }));
    expect(input).toBeVisible(); expect(input).toHaveValue(`${saved.actions[0].description} keep my draft`); expect(api.saveWork).not.toHaveBeenCalled();
  });

  it("keeps a Work draft while editing a steward before entering the chapter", async () => {
    vi.mocked(api.loadWorld).mockResolvedValue({ ...world, chapter: null });
    const steward: api.Steward = { ...metadata, id: "00000000-0000-4000-8000-000000000088", name: "Lark", title: "", emblem: "heron", crest: "beacon", palette: "tide" };
    vi.mocked(api.saveSteward).mockResolvedValue({ ...saved, generation: "next", identity: { steward } });
    const user = userEvent.setup({ delay: null });
    await ready();
    const input = await editAction(user);
    await user.type(input, " draft");
    await user.click(screen.getByRole("button", { name: "World" }));
    const edit = await screen.findByRole("button", { name: "Edit steward" });
    await user.click(edit);
    expect(screen.getByRole("main", { hidden: true })).toHaveAttribute("inert");
    await user.keyboard("Lark");
    await user.click(screen.getByRole("button", { name: "Save steward" }));
    await waitFor(() => expect(edit).toHaveFocus());
    expect(screen.getByRole("main")).not.toHaveAttribute("inert");
    expect(api.saveSteward).toHaveBeenCalledWith(expect.objectContaining({ expected_generation: generation, name: "Lark" }));
    await user.click(screen.getByRole("button", { name: "Work" }));
    expect(input).toHaveValue(saved.actions[0].description + " draft");
    expect(screen.getByRole("button", { name: "Save next action and note" })).toBeEnabled();
    expect(api.saveWork).not.toHaveBeenCalled();
    expect(api.worldCommand).not.toHaveBeenCalled();
  });

  it("keeps a hidden evidence draft when a steward save conflicts with another writer's focus change", async () => {
    const initial = { ...saved, progress: progressWorkspace.progress };
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce(initial)
      .mockResolvedValue({ ...initial, generation: "next", selected_objective_id: secondId });
    vi.mocked(api.loadWorld).mockResolvedValue({ ...world, chapter: null });
    vi.mocked(api.saveSteward).mockRejectedValueOnce({ code: "conflict", message: "Saved records changed." });
    const user = userEvent.setup({ delay: null });
    await ready();
    await user.click(screen.getByText("Progress and evidence"));
    await user.click(screen.getByRole("button", { name: "Record evidence" }));
    await user.type(screen.getByLabelText("What happened or was observed?"), "Keep this evidence");
    await user.click(screen.getByRole("button", { name: "World" }));
    await user.click(await screen.findByRole("button", { name: "Edit steward" }));
    await user.keyboard("Lark");
    await user.click(screen.getByRole("button", { name: "Save steward" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Saved records changed.");
    expect(screen.getByRole("button", { name: "Save steward" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Refresh and keep draft" })).toBeNull();
    expect(screen.getByText(/A draft is open in Work/)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Steward name" })).toHaveValue("Lark");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Discard draft" }));
    await user.click(screen.getByRole("button", { name: "Work" }));
    expect(screen.getByLabelText("What happened or was observed?")).toHaveValue("Keep this evidence");
    expect(api.loadWorkspace).toHaveBeenCalledOnce();
    expect(api.saveSteward).toHaveBeenCalledOnce();
  });

  it.each(["e00", "e01"] as const)("withholds strategic content throughout active %s and exposes explicit study lifecycle controls", async phase => {
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...saved, study: { ...emptyStudy, epochs: [studyEpoch], manifests: [{ ...studyManifest, phase }] } });
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "World" }));
    expect(screen.getByRole("heading", { name: `Strategic World is withheld during ${phase.toUpperCase()}` })).toBeVisible();
    expect(api.loadWorld).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Enter River Reach" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit steward|Settlement journal/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Return to study settings" }));
    expect(screen.getByText("Schedules and optional studies").closest("details")).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: `Review ${phase.toUpperCase()} lifecycle` })).toBeVisible();
  });

  it("prevents view navigation from bypassing construction confirmation", async () => {
    vi.mocked(api.loadWorld).mockResolvedValue(queuedWorld); vi.mocked(api.previewWorld).mockResolvedValue(validPreview);
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "World" }));
    await user.click(await screen.findByRole("button", { name: "Complete construction" }));
    expect(screen.getByRole("button", { name: "Work" })).toBeDisabled(); expect(screen.getByRole("button", { name: "Chronicle" })).toBeDisabled();
    await user.keyboard("{Escape}"); expect(screen.getByRole("button", { name: "Work" })).toBeEnabled(); expect(api.worldCommand).not.toHaveBeenCalled();
  });

  it("retains a layout draft through Work editing and saving while omitting the hidden province scene", async () => {
    vi.mocked(api.loadWorld).mockResolvedValue(fundedWorld); vi.mocked(api.previewWorld).mockResolvedValue(validPreview);
    vi.mocked(api.saveWork).mockResolvedValue({ ...saved, generation: "00000000-0000-4000-8000-000000000222" });
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "World" }));
    await user.click(await screen.findByRole("button", { name: "Reconfigure" })); await user.click(screen.getByRole("button", { name: "Remove Survey Lodge 1" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save free layout" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Work" })); expect(document.querySelector(".rr-map")).toBeNull();
    const input = await editAction(user); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); await user.type(input, " edited while layout rests");
    await user.click(screen.getByRole("button", { name: "Save next action and note" })); await user.click(screen.getByRole("button", { name: "World" }));
    expect(await screen.findByRole("heading", { name: "Layout preview" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Remove Survey Lodge 1" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save free layout" })).toBeEnabled()); expect(api.worldCommand).not.toHaveBeenCalled();
    expect(api.loadWorld).toHaveBeenCalledTimes(2);
  });

  it("guards a world layout draft before consequential restore or reload", async () => {
    vi.mocked(api.loadWorld).mockResolvedValue(fundedWorld); vi.mocked(api.previewWorld).mockResolvedValue(validPreview); vi.mocked(api.previewImport).mockResolvedValue(incoming);
    const user = userEvent.setup(); await ready(); await user.click(screen.getByRole("button", { name: "World" }));
    await user.click(await screen.findByRole("button", { name: "Reconfigure" })); await user.click(screen.getByRole("button", { name: "Remove Survey Lodge 1" }));
    await user.click(screen.getByRole("button", { name: "Reload saved records" })); expect(screen.getByRole("dialog", { name: "Keep your unsaved draft?" })).toBeVisible(); await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await user.click(screen.getByRole("button", { name: "Import records" })); await user.click(await screen.findByRole("button", { name: "Replace local records" }));
    expect(screen.getByRole("dialog", { name: "Keep your unsaved draft?" })).toBeVisible(); expect(api.restoreImport).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Keep editing" })); expect(screen.getByRole("heading", { name: "Layout preview" })).toBeVisible();
  });

  it("immediately presents the saved objective, action, stop and note on launch", async () => {
    await ready();
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
    expect(screen.getByText("Stop after marking three planting spots.")).toBeInTheDocument();
    expect(screen.getByText("Compare the sunny corner next time.")).toBeInTheDocument();
    expect(screen.getByText("A diagram names three herbs and their positions.")).toBeInTheDocument();
    expect(screen.getByLabelText("Parent objective")).toHaveValue(objectiveId);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    const context = screen.getByText("Objective and criterion").closest("details");
    expect(context).not.toHaveAttribute("open");
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" }).compareDocumentPosition(context!))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("guards an unsaved opportunity before switching work and restores its input focus", async () => {
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...saved, study: { ...emptyStudy, epochs: [studyEpoch] } });
    const user = userEvent.setup(); await ready();
    await user.click(screen.getByText(/Work opportunities/)); await user.click(screen.getByRole("button", { name: "Plan an opportunity" }));
    const definition = screen.getByLabelText("What observable first action will count as a meaningful start?"); await user.clear(definition); await user.type(definition, "Keep this prospective definition");
    await user.selectOptions(screen.getByLabelText("Parent objective"), secondId);
    expect(screen.getByRole("dialog", { name: "Keep your unsaved draft?" })).toBeInTheDocument(); expect(api.selectObjective).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Keep editing" })); expect(definition).toHaveValue("Keep this prospective definition"); await waitFor(() => expect(definition).toHaveFocus());
  });

  it("edits project and objective fields without changing their relationships", async () => {
    vi.mocked(api.updateProject).mockResolvedValue(saved);
    vi.mocked(api.updateObjective).mockResolvedValue(saved);
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "Edit project" }));
    await user.clear(screen.getByLabelText("Project name"));
    await user.paste("Sample planting plan");
    await user.click(screen.getByRole("button", { name: "Save project" }));
    expect(api.updateProject).toHaveBeenCalledWith({ expected_generation: generation, id: projectId, title: "Sample planting plan" });
    await user.click(screen.getByRole("button", { name: "Edit objective" }));
    await user.clear(screen.getByLabelText(/Criterion:/));
    await user.click(screen.getByRole("button", { name: "Save objective" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Criterion needs a nonempty value.");
    expect(api.updateObjective).not.toHaveBeenCalled();
    await user.paste("The diagram has three labels.");
    await user.click(screen.getByRole("button", { name: "Save objective" }));
    expect(api.updateObjective).toHaveBeenCalledWith({ expected_generation: generation, id: objectiveId, title: saved.objectives[0].title, criterion: "The diagram has three labels." });
  });

  it("creates a project and then links a bounded objective with an explicit criterion", async () => {
    const empty: Workspace = { ...saved, selected_objective_id: null, projects: [], objectives: [], actions: [], notes: [] };
    const withProject = { ...empty, generation: "project-generation", projects: saved.projects };
    const withObjective = { ...withProject, selected_objective_id: objectiveId, objectives: [saved.objectives[0]] };
    vi.mocked(api.loadWorkspace).mockResolvedValue(empty);
    vi.mocked(api.createProject).mockResolvedValue(withProject);
    vi.mocked(api.createObjective).mockResolvedValue(withObjective);
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "Create your first project" }));
    await user.type(screen.getByLabelText("Project name"), "Sample garden");
    await user.click(screen.getByRole("button", { name: "Save project" }));
    expect(api.createProject).toHaveBeenCalledWith({ expected_generation: generation, title: "Sample garden" });
    await user.click(screen.getByRole("button", { name: "New objective" }));
    await user.type(screen.getByLabelText("Bounded objective"), "Plan a small herb bed");
    await user.type(screen.getByLabelText(/Criterion:/), "A diagram names three herbs and their positions.");
    await user.click(screen.getByRole("button", { name: "Save objective" }));
    expect(api.createObjective).toHaveBeenCalledWith({ expected_generation: "project-generation", project_id: projectId, title: "Plan a small herb bed", criterion: "A diagram names three herbs and their positions." });
    expect(screen.getByLabelText("Parent objective")).toHaveValue(objectiveId);
    expect(screen.getByRole("button", { name: "Add next action" })).toBeInTheDocument();
  });

  it("rejects whitespace-only required input without calling the backend", async () => {
    const user = userEvent.setup({ delay: null }); await ready();
    const input = await editAction(user); await user.clear(input); await user.type(input, "   ");
    await user.click(screen.getByRole("button", { name: "Save next action and note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Next action needs a nonempty value.");
    expect(input).toHaveFocus(); expect(api.saveWork).not.toHaveBeenCalled();
  });

  it("associates a visible criterion error with the focused field and clears it on edit", async () => {
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "Edit objective" }));
    const criterion = screen.getByLabelText(/Criterion:/);
    await user.clear(criterion);
    await user.click(screen.getByRole("button", { name: "Save objective" }));
    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Criterion needs a nonempty value.");
    expect(criterion.parentElement).toContainElement(error);
    expect(criterion).toHaveAttribute("aria-invalid", "true");
    expect(criterion).toHaveAttribute("aria-describedby", "criterion-error criterion-help");
    expect(criterion).toHaveAccessibleDescription(/Criterion needs a nonempty value/);
    expect(criterion).toHaveFocus();
    expect(api.updateObjective).not.toHaveBeenCalled();
    await user.paste("The diagram includes three labels.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(criterion).not.toHaveAttribute("aria-invalid");
    expect(criterion).toHaveAttribute("aria-describedby", "criterion-help");
  });

  it("counts Unicode scalars and preserves accepted text instead of truncating it", async () => {
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "New project" }));
    const title = "🌱".repeat(120);
    await user.click(screen.getByLabelText("Project name")); await user.paste(title);
    vi.mocked(api.createProject).mockResolvedValue(saved);
    await user.click(screen.getByRole("button", { name: "Save project" }));
    expect(api.createProject).toHaveBeenCalledWith({ expected_generation: generation, title });
  });

  it("preserves edits and the previously saved action when a save fails", async () => {
    vi.mocked(api.saveWork).mockRejectedValue({ code: "storage_error", message: "The records could not be saved." });
    const user = userEvent.setup({ delay: null }); await ready();
    const input = await editAction(user); await user.clear(input); await user.type(input, "Draw the sunny corner");
    await user.click(screen.getByRole("button", { name: "Save next action and note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The records could not be saved.");
    expect(within(screen.getByRole("region", { name: "Edit next action and note" })).getByRole("alert"))
      .toHaveTextContent("The records could not be saved.");
    expect(input).toHaveValue("Draw the sunny corner");
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
    expect(screen.queryByText("Next action and note saved on this device.")).not.toBeInTheDocument();
  });

  it("announces a save only after the backend commits and prevents duplicate submission", async () => {
    let resolve!: (value: Workspace) => void;
    vi.mocked(api.saveWork).mockReturnValue(new Promise((done) => { resolve = done; }));
    const user = userEvent.setup({ delay: null }); await ready();
    const input = await editAction(user); await user.clear(input); await user.type(input, "Draw the sunny corner");
    await user.clear(screen.getByLabelText(/Resumption note/));
    await user.click(screen.getByRole("button", { name: "Save next action and note" }));
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(screen.queryByText("Next action and note saved on this device.")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
    expect(api.saveWork).toHaveBeenCalledOnce();
    expect(api.saveWork).toHaveBeenCalledWith({ expected_generation: generation, objective_id: objectiveId, description: "Draw the sunny corner", stop_condition: saved.actions[0].stop_condition, note: null });
    await act(async () => resolve({ ...saved, generation: "new-generation", actions: [{ ...saved.actions[0], description: "Draw the sunny corner", revision: 2 }], notes: [] }));
    expect(await screen.findByText("Next action and note saved on this device.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Draw the sunny corner" })).toBeInTheDocument();
    expect(screen.getByText("No resumption note saved.")).toBeInTheDocument();
  });

  it("guards objective switches and keeps selection authoritative until confirmed", async () => {
    vi.mocked(api.selectObjective).mockResolvedValue({ ...saved, selected_objective_id: secondId });
    const user = userEvent.setup({ delay: null }); await ready(); const input = await editAction(user); await user.type(input, " draft");
    await user.selectOptions(screen.getByLabelText("Parent objective"), secondId);
    const dialog = await screen.findByRole("dialog", { name: "Keep your unsaved draft?" });
    expect(api.selectObjective).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Parent objective")).toHaveValue(objectiveId);
    expect(within(dialog).getByRole("button", { name: "Keep editing" })).toHaveFocus();
    await user.keyboard("{Escape}"); expect(input).toHaveValue("Sketch the bed on paper draft");
    await user.selectOptions(screen.getByLabelText("Parent objective"), secondId);
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    expect(api.selectObjective).toHaveBeenCalledWith({ expected_generation: generation, id: secondId });
    await waitFor(() => expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("keeps a conflict draft until the user explicitly reloads and discards it", async () => {
    vi.mocked(api.saveWork).mockRejectedValue({ code: "conflict", message: "The local workspace changed." });
    const user = userEvent.setup({ delay: null }); await ready(); const input = await editAction(user); await user.type(input, " draft");
    await user.click(screen.getByRole("button", { name: "Save next action and note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The local workspace changed.");
    await user.click(screen.getAllByRole("button", { name: "Reload saved records" })[0]);
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(api.loadWorkspace).toHaveBeenCalledOnce(); expect(input).toHaveValue("Sketch the bed on paper draft");
    await user.click(screen.getAllByRole("button", { name: "Reload saved records" })[0]);
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    expect(await screen.findByText("Saved records reloaded.")).toBeInTheDocument();
    expect(api.loadWorkspace).toHaveBeenCalledTimes(2);
  });

  it("previews both count sets and allows cancellation without restoring", async () => {
    vi.mocked(api.previewImport).mockResolvedValue(incoming);
    const user = userEvent.setup({ delay: null }); await ready(); await user.click(screen.getByRole("button", { name: "Import records" }));
    const dialog = await screen.findByRole("dialog", { name: "Review import" });
    expect(within(dialog).getByText("sample-records.json")).toBeInTheDocument();
    expect(within(dialog).getByRole("row", { name: "Objectives 2 3" })).toBeInTheDocument();
    expect(within(dialog).getByRole("row", { name: "Acceptances 1 1" })).toBeInTheDocument();
    expect(within(dialog).getByRole("row", { name: "Build Credits 4 2" })).toBeInTheDocument();
    expect(within(dialog).getByText(/Complete replacement includes accepted progress and reward history/)).toBeInTheDocument();
    expect(within(dialog).getByText(/replaces all local records/)).toBeInTheDocument();
    expect(api.restoreImport).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel import" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(api.restoreImport).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
  });

  it("requires explicit replacement and guards a dirty draft before restore", async () => {
    vi.mocked(api.previewImport).mockResolvedValue(incoming);
    vi.mocked(api.restoreImport).mockResolvedValue({ workspace: { ...saved, selected_objective_id: secondId }, backup_created: true, unchanged: false });
    const user = userEvent.setup({ delay: null }); await ready(); const input = await editAction(user); await user.type(input, " draft");
    await user.click(screen.getByRole("button", { name: "Import records" }));
    await user.click(await screen.findByRole("button", { name: "Replace local records" }));
    expect(api.restoreImport).not.toHaveBeenCalled(); await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(input).toHaveValue("Sketch the bed on paper draft");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import records" }));
    await user.click(screen.getByRole("button", { name: "Replace local records" }));
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    expect(api.restoreImport).toHaveBeenCalledWith({ token: incoming.token, expected_generation: incoming.generation });
    expect(await screen.findByText(/A backup of the previous local records was created/)).toBeInTheDocument();
    expect(screen.getByLabelText("Parent objective")).toHaveValue(secondId);
  });

  it("treats canceled native file dialogs as cancellation", async () => {
    vi.mocked(api.exportWorkspace).mockResolvedValue(null); vi.mocked(api.previewImport).mockResolvedValue(null);
    const user = userEvent.setup({ delay: null }); await ready(); await user.click(screen.getByRole("button", { name: "Export records" }));
    await user.click(screen.getByRole("button", { name: "Import records" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(screen.queryByText(/exported to/)).not.toBeInTheDocument();
    expect(api.restoreImport).not.toHaveBeenCalled();
  });

  it("reports a rejected import from Records without opening a preview or changing saved work", async () => {
    vi.mocked(api.previewImport).mockRejectedValue({ code: "invalid_import", message: "The selected file is not a valid record set. No records were changed." });
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "Import records" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The selected file is not a valid record set. No records were changed.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.restoreImport).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
    expect(screen.getByText("Compare the sunny corner next time.")).toBeInTheDocument();
  });

  it("keeps local records and the draft intact when a confirmed restore fails", async () => {
    vi.mocked(api.previewImport).mockResolvedValue(incoming);
    vi.mocked(api.restoreImport).mockRejectedValue({ code: "backup_failed", message: "A backup could not be created. No records were replaced." });
    const user = userEvent.setup({ delay: null }); await ready();
    const input = await editAction(user); await user.type(input, " draft");
    await user.click(screen.getByRole("button", { name: "Import records" }));
    await user.click(await screen.findByRole("button", { name: "Replace local records" }));
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No records were replaced.");
    await user.click(screen.getByRole("button", { name: "Cancel import" }));
    expect(input).toHaveValue("Sketch the bed on paper draft");
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
  });

  it("shows a native connection failure and supports retry by keyboard", async () => {
    vi.mocked(api.loadWorkspace).mockRejectedValueOnce(new Error("A native desktop connection is required."));
    const user = userEvent.setup({ delay: null }); render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("A native desktop connection is required.");
    expect(screen.getByText(`v${version}`)).toBeVisible();
    await user.tab(); expect(screen.getByRole("button", { name: "Retry connection" })).toHaveFocus();
    await user.keyboard("{Enter}"); expect(await screen.findByRole("heading", { name: "Work" })).toBeInTheDocument();
  });

  it("keeps keyboard focus in the import dialog while restoration is pending", async () => {
    let finish!: (value: api.RestoreResult) => void;
    vi.mocked(api.previewImport).mockResolvedValue({ ...incoming, schema_version: 9,
      incoming_counts: { ...incoming.incoming_counts, captures: 3, capture_commands: 4, flow_steps: 5, flow_references: 2, routine_definitions: 4, routine_occurrences: 7, stewards: 1 } });
    vi.mocked(api.restoreImport).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "Import records" }));
    const dialog = await screen.findByRole("dialog", { name: "Review import" });
    expect(within(dialog).getByRole("row", { name: "Captures 0 3" })).toBeVisible();
    expect(within(dialog).getByRole("row", { name: "Capture commands 0 4" })).toBeVisible();
    expect(within(dialog).getByRole("row", { name: "Flow steps 0 5" })).toBeVisible();
    expect(within(dialog).getByRole("row", { name: "Flow references 0 2" })).toBeVisible();
    expect(within(dialog).getByRole("row", { name: "Routine definitions 0 4" })).toBeVisible();
    expect(within(dialog).getByRole("row", { name: "Routine occurrences 0 7" })).toBeVisible();
    expect(within(dialog).getByRole("row", { name: "Stewards 0 1" })).toBeVisible();
    const cancel = within(dialog).getByRole("button", { name: "Cancel import" });
    const replace = within(dialog).getByRole("button", { name: "Replace local records" });
    expect(cancel).toHaveAccessibleDescription(/Records missing from the file will be removed/);
    expect(replace).toHaveAccessibleDescription(/Records missing from the file will be removed/);
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true }); expect(replace).toHaveFocus();
    await user.tab(); expect(cancel).toHaveFocus();
    await user.tab(); await user.keyboard("{Enter}");
    expect(within(dialog).getByRole("button", { name: "Restoring..." })).toBeDisabled();
    await user.tab(); expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab({ shift: true }); expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}"); expect(dialog).toBeInTheDocument();
    await act(async () => finish({ workspace: saved, backup_created: false, unchanged: true }));
    expect(await screen.findByText(/already matches your saved records/)).toBeInTheDocument();
  });

  it("focuses the replacement editor after discarding a draft of the same kind", async () => {
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.keyboard("First draft");
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    await waitFor(() => expect(screen.getByLabelText("Project name")).toHaveFocus());
    expect(screen.getByLabelText("Project name")).toHaveValue("");
  });

  it("completes the creation flow with keyboard controls and recovers the confirmed workspace on remount", async () => {
    const empty: Workspace = { ...saved, selected_objective_id: null, projects: [], objectives: [], actions: [], notes: [] };
    const withProject = { ...empty, generation: "project-generation", projects: saved.projects };
    const withObjective = { ...withProject, generation: "objective-generation", selected_objective_id: objectiveId, objectives: [saved.objectives[0]] };
    const withWork = { ...withObjective, generation: "work-generation", actions: saved.actions, notes: saved.notes };
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce(empty).mockResolvedValue(withWork);
    vi.mocked(api.createProject).mockResolvedValue(withProject);
    vi.mocked(api.createObjective).mockResolvedValue(withObjective);
    vi.mocked(api.saveWork).mockResolvedValue(withWork);
    const user = userEvent.setup({ delay: null }); await ready();
    for (const name of ["Work", "World", "Chronicle", "Weekly review", "Routines", "Inbox", "Quick capture", "Create your first project"]) {
      await user.tab();
      expect(screen.getByRole("button", { name })).toHaveFocus();
    }
    await user.keyboard("{Enter}"); expect(screen.getByLabelText("Project name")).toHaveFocus();
    await user.keyboard(`${saved.projects[0].title}{Enter}`);
    await screen.findByText("Project saved on this device.");
    expect(screen.getByRole("heading", { name: "Work" })).toHaveFocus();
    for (let index = 0; index < 4; index += 1) await user.tab();
    expect(screen.getByRole("button", { name: "New objective" })).toHaveFocus();
    await user.keyboard("{Enter}"); expect(screen.getByLabelText("Bounded objective")).toHaveFocus();
    await user.keyboard(saved.objectives[0].title);
    await user.tab(); expect(screen.getByLabelText(/Criterion:/)).toHaveFocus();
    await user.keyboard(saved.objectives[0].criterion);
    await user.tab(); expect(screen.getByRole("button", { name: "Save objective" })).toHaveFocus();
    await user.keyboard("{Enter}"); await screen.findByText("Objective and criterion saved on this device.");
    await user.tab(); expect(screen.getByRole("button", { name: "Add next action" })).toHaveFocus();
    await user.keyboard("{Enter}"); expect(screen.getByLabelText("Next action: what will you do?")).toHaveFocus();
    await user.keyboard(saved.actions[0].description);
    await user.tab(); expect(screen.getByLabelText(/Stop condition:/)).toHaveFocus();
    await user.keyboard(saved.actions[0].stop_condition);
    await user.tab(); expect(screen.getByLabelText(/Resumption note/)).toHaveFocus();
    await user.keyboard(saved.notes[0].text);
    await user.tab(); expect(screen.getByRole("button", { name: "Save next action and note" })).toHaveFocus();
    await user.keyboard("{Enter}"); await screen.findByText("Next action and note saved on this device.");
    expect(api.saveWork).toHaveBeenCalledWith({ expected_generation: "objective-generation", objective_id: objectiveId, description: saved.actions[0].description, stop_condition: saved.actions[0].stop_condition, note: saved.notes[0].text });
    cleanup(); await ready();
    expect(screen.getByRole("heading", { name: saved.actions[0].description })).toBeInTheDocument();
    expect(screen.getByText(saved.notes[0].text)).toBeInTheDocument();
    expect(screen.getByLabelText("Parent objective")).toHaveValue(objectiveId);
    expect(api.loadWorkspace).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["overlong", "x".repeat(121), "Project name must be 120 characters or fewer."],
    ["null-containing", "Sample\0project", "Project name cannot contain a null character."],
  ])("retains %s input for correction and blocks the native mutation", async (_kind, value, message) => {
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.paste(value);
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Project name")).toHaveFocus();
    expect(screen.getByLabelText("Project name")).toHaveValue(value);
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it("retains a draft when a discard-confirmed reload fails, then allows retry", async () => {
    vi.mocked(api.loadWorkspace).mockRejectedValueOnce({ code: "storage_error", message: "Records could not be read." }).mockResolvedValue(saved);
    const user = userEvent.setup({ delay: null }); render(<App />);
    await user.click(await screen.findByRole("button", { name: "Retry connection" }));
    const input = await editAction(user); await user.type(input, " retained draft");
    vi.mocked(api.loadWorkspace).mockRejectedValueOnce({ code: "storage_error", message: "Records could not be read." });
    await user.click(screen.getByRole("button", { name: "Reload saved records" }));
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Records could not be read.");
    expect(input).toHaveValue(`${saved.actions[0].description} retained draft`);
    expect(screen.getByRole("heading", { name: saved.actions[0].description })).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Reload saved records" })[0]);
    await user.keyboard("{Escape}"); expect(input).toHaveFocus();
  });

  it("explains a stale import preview without modifying the saved workspace", async () => {
    vi.mocked(api.previewImport).mockResolvedValue(incoming);
    vi.mocked(api.restoreImport).mockRejectedValue({ code: "conflict", message: "The local workspace changed." });
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByRole("button", { name: "Import records" }));
    await user.click(await screen.findByRole("button", { name: "Replace local records" }));
    const dialog = screen.getByRole("dialog", { name: "Review import" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Cancel and preview the file again to review the latest local records.");
    expect(screen.getByRole("heading", { name: saved.actions[0].description })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import records" })).toHaveFocus();
  });

  it("exports only saved records, preserves a draft, and reports export failures visibly", async () => {
    vi.mocked(api.exportWorkspace).mockResolvedValueOnce({ file_name: "synthetic-records.json" })
      .mockRejectedValueOnce({ code: "storage_error", message: "The export could not be written." });
    const user = userEvent.setup({ delay: null }); await ready();
    const input = await editAction(user); await user.type(input, " draft");
    await user.click(screen.getByRole("button", { name: "Export records" }));
    expect(await screen.findByText("Saved records exported to synthetic-records.json.")).toBeInTheDocument();
    expect(input).toHaveValue(`${saved.actions[0].description} draft`);
    expect(api.saveWork).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Export records" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The export could not be written.");
    expect(input).toHaveValue(`${saved.actions[0].description} draft`);
    expect(screen.queryByText("Saved records exported to synthetic-records.json.")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: saved.actions[0].description })).toBeInTheDocument();
  });

  it("keeps saved work primary and directs locked criterion changes to versioned progress", async () => {
    vi.mocked(api.loadWorkspace).mockResolvedValue(progressWorkspace);
    const user = userEvent.setup({ delay: null }); await ready();
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" }).compareDocumentPosition(screen.getByText("Progress and evidence"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByText(/Build Credits/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit objective" }));
    expect(screen.queryByLabelText(/Criterion:/)).not.toBeInTheDocument();
    expect(screen.getByText(/Use Progress and evidence to prepare a new version/)).toBeInTheDocument();
    expect(screen.getByLabelText("Bounded objective")).toHaveValue(progressWorkspace.objectives[0].title);
  });

  it("guards progress drafts across selection and retains them after a failed reload", async () => {
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...progressWorkspace, objectives: [...progressWorkspace.objectives, saved.objectives[1]] });
    const user = userEvent.setup({ delay: null }); await ready();
    await user.click(screen.getByText("Progress and evidence"));
    await user.click(screen.getByRole("button", { name: "Record evidence" }));
    await user.type(screen.getByLabelText("What happened or was observed?"), "Three positions were labeled.");
    await user.selectOptions(screen.getByLabelText("Parent objective"), secondId);
    expect(await screen.findByRole("dialog", { name: "Keep your unsaved draft?" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(api.selectObjective).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText("Evidence source")).toHaveFocus());
    vi.mocked(api.loadWorkspace).mockRejectedValueOnce({ code: "storage_error", message: "Records could not be read." });
    await user.click(screen.getByRole("button", { name: "Reload saved records" }));
    await user.click(screen.getByRole("button", { name: "Discard draft and continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Records could not be read.");
    expect(screen.getByLabelText("What happened or was observed?")).toHaveValue("Three positions were labeled.");
    expect(screen.getByRole("heading", { name: "Sketch the bed on paper" })).toBeInTheDocument();
  });
});
