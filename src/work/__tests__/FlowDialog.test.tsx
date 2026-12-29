import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import * as api from "../../platform/client";
import { id, progressWorkspace, timestamp } from "../../progress/__tests__/fixtures";
import { epoch, opportunity } from "../../study/__tests__/fixtures";

vi.mock("../../platform/client", async (load) => ({
  ...await load<typeof api>(), loadWorkspace: vi.fn(), backupStatus: vi.fn(), changeFlow: vi.fn(),
  saveWork: vi.fn(), recordCheckpoint: vi.fn(), acceptProgress: vi.fn(), selectObjective: vi.fn(),
  planOpportunity: vi.fn(), planOrdinaryOpportunity: vi.fn(),
}));

const metadata = { revision: 1, created_at: timestamp, updated_at: timestamp, objective_id: id(2) };
const base = { ...progressWorkspace, notes: [{ ...metadata, id: id(4), text: "Review the sunny side" }] };
const first: api.QueuedStep = { ...metadata, id: id(301), current_action_id: null, description: "Check soil",
  position: 0, stop_condition: "The test is recorded", status: "ready", blocked_reason: null };
const second: api.QueuedStep = { ...first, id: id(302), position: 1, description: "Choose pots", stop_condition: "Two pots chosen" };
const current: api.FlowStep = { ...metadata, id: id(303), current_action_id: base.actions[0].id, position: null,
  description: null, stop_condition: null, status: "ready", blocked_reason: null };
const reference: api.FlowReference = { ...metadata, id: id(304), label: "Seed notes", location: "file:///synthetic/seeds.md" };
const withSteps = (...steps: api.FlowStep[]): api.Workspace => ({ ...base, flow: { steps, references: [] } });
const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
const control = (name: string) => dialog().getByRole("button", { name });
const input = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const row = (text: string) => within(dialog().getByText(text).closest("li")!);
const rowButton = (text: string, name: string) => row(text).getByRole("button", { name });
const saved = (next: api.Workspace, generation = id(400)) => vi.mocked(api.changeFlow).mockResolvedValueOnce({ ...next, generation });

async function open(start: api.Workspace = base) {
  vi.mocked(api.loadWorkspace).mockResolvedValue(start);
  render(<App />);
  const launcher = await screen.findByRole("button", { name: "Project flow" });
  const user = userEvent.setup({ delay: null });
  await user.click(launcher);
  return user;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.backupStatus).mockResolvedValue({ state: "ready", latest_successful_day: null, snapshot_count: 0, warning: null });
});
afterEach(cleanup);

describe("Project flow", () => {
  it("adds a step without a current action and keeps the draft protected until a confirmed save", async () => {
    const user = await open({ ...base, actions: [], notes: [] });
    expect(control("Add step")).toHaveFocus();
    await user.keyboard("{Enter}");
    const field = dialog().getByLabelText("Action");
    expect(field).toHaveFocus();
    await user.type(field, first.description);
    await user.click(control("Save step"));
    expect(dialog().getByLabelText("Stop condition")).toHaveFocus();
    expect(api.changeFlow).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(control("Keep editing")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(dialog().getByLabelText("Action")).toHaveValue(first.description);
    input("Stop condition", first.stop_condition);
    let finish!: (result: api.Workspace) => void;
    vi.mocked(api.changeFlow).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await user.click(control("Save step"));
    expect(control("Save step")).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog().getByLabelText("Action")).toHaveValue(first.description);
    expect(api.changeFlow).toHaveBeenCalledWith({ expected_generation: base.generation, objective_id: id(2),
      change: { kind: "add_step", description: first.description, stop_condition: first.stop_condition } });
    await act(async () => finish({ ...withSteps(first), actions: [], notes: [], generation: id(400) }));
    expect(rowButton(first.description, "Make current")).toBeEnabled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(button("Project flow")).toHaveFocus());
    expect(screen.getByText(/No next action saved yet/)).toBeVisible();
    expect(api.saveWork).not.toHaveBeenCalled();
  });

  it("orders just the focused objective by position, sends the complete order and preserves row focus", async () => {
    const extras = Array.from({ length: 19 }, (_, n) => ({ ...first, position: n + 2, id: id(500 + n), description: "Plant " + n }));
    const other = { ...first, id: id(600), objective_id: id(8), description: "Other objective" };
    const user = await open(withSteps(other, second, first, ...extras));
    expect(dialog().queryByText(other.description)).toBeNull();
    expect(dialog().getAllByRole("listitem")).toHaveLength(20);
    expect(rowButton(first.description, "Move up")).toBeDisabled();
    saved(withSteps(other, { ...second, position: 0 }, { ...first, position: 1 }, ...extras));
    await user.click(rowButton(first.description, "Move down"));
    expect(api.changeFlow).toHaveBeenCalledWith({ expected_generation: base.generation, objective_id: id(2),
      change: { kind: "reorder", step_ids: [second.id, first.id, ...extras.map((step) => step.id)] } });
    const rows = dialog().getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(second.description); await waitFor(() => expect(rows[1]).toHaveFocus());
    await user.click(control("Show more steps"));
    expect(rowButton("Plant 18", "Move down")).toBeDisabled();
  });

  it("edits, blocks, unblocks, completes and reopens a queued step without advancing Work", async () => {
    const user = await open(withSteps(first));
    const edit = { ...first, description: "Check soil pH" };
    const blocked: api.QueuedStep = { ...edit, status: "blocked", blocked_reason: "Waiting for paper" };
    saved(withSteps(edit)); saved(withSteps(blocked), id(401)); saved(withSteps(edit), id(402));
    saved(withSteps({ ...edit, status: "done" }), id(403)); saved(withSteps(edit), id(404));
    await user.click(control("Edit step")); input("Action", edit.description); await user.click(control("Save step"));
    await user.click(rowButton(edit.description, "Block")); input("Blocked reason", "🌱".repeat(501));
    await user.click(control("Save blocker"));
    expect(dialog().getByRole("alert")).toHaveTextContent("500");
    input("Blocked reason", blocked.blocked_reason!); await user.click(control("Save blocker"));
    expect(row(edit.description).getByText(blocked.blocked_reason!)).toBeVisible();
    expect(row(edit.description).queryByRole("button", { name: "Make current" })).toBeNull();
    await user.click(control("Unblock")); await user.click(rowButton(edit.description, "Mark done"));
    expect(row(edit.description).queryByRole("button", { name: "Make current" })).toBeNull();
    await user.click(control("Reopen"));
    expect(vi.mocked(api.changeFlow).mock.calls.map(([input]) => input.change)).toEqual([
      { kind: "edit_step", step_id: first.id, description: edit.description, stop_condition: first.stop_condition },
      ...["blocked", "ready", "done", "ready"].map((status) => ({ kind: "set_status", step_id: first.id,
        status, blocked_reason: status === "blocked" ? blocked.blocked_reason : null })),
    ]);
    expect(api.acceptProgress).not.toHaveBeenCalled(); expect(api.selectObjective).not.toHaveBeenCalled();
    await user.click(control("Close project flow"));
    expect(screen.getByRole("heading", { name: base.actions[0].description })).toBeVisible();
  });

  it("displays a current blocker on Work and requires a deliberate switch", async () => {
    const user = await open(withSteps(first));
    const blocked: api.FlowStep = { ...current, status: "blocked", blocked_reason: "Awaiting label stock" };
    saved(withSteps(first, blocked));
    await user.click(within(dialog().getByRole("region", { name: "Current action" })).getByRole("button", { name: "Block" }));
    input("Blocked reason", blocked.blocked_reason!); await user.click(control("Save blocker"));
    expect(api.changeFlow).toHaveBeenCalledWith(expect.objectContaining({ change: {
      kind: "set_status", step_id: null, status: "blocked", blocked_reason: blocked.blocked_reason } }));
    await user.click(control("Close project flow"));
    expect(screen.getByText(blocked.blocked_reason!)).toBeVisible();
    await user.click(button("Project flow")); await user.click(control("Make current"));
    expect(control("Cancel")).toHaveFocus();
    expect(dialog().getByText(/will take this step/)).toHaveTextContent(base.actions[0].description);
    await user.keyboard("{Escape}"); expect(api.changeFlow).toHaveBeenCalledTimes(1);
    const displaced: api.QueuedStep = { ...first, id: current.id, status: blocked.status, blocked_reason: blocked.blocked_reason,
      description: base.actions[0].description, stop_condition: base.actions[0].stop_condition };
    const selected = { ...base.actions[0], revision: 2, description: first.description, stop_condition: first.stop_condition };
    saved({ ...withSteps({ ...current, id: first.id }, displaced), actions: [selected] }, id(401));
    await user.click(control("Make current")); await user.click(control("Confirm switch"));
    expect(api.changeFlow).toHaveBeenLastCalledWith({ expected_generation: id(400), objective_id: id(2), change: { kind: "make_current", step_id: first.id } });
    expect(row(displaced.description).getByText(blocked.blocked_reason!)).toBeVisible();
    await user.click(control("Close project flow"));
    expect(screen.getByRole("heading", { name: selected.description })).toBeVisible();
    expect(screen.getByText(base.notes[0].text)).toBeVisible();
  });

  it("clears a temporary smaller entry and its fields when switching actions", async () => {
    const user = await open(withSteps(first));
    await user.click(control("Close project flow"));
    await user.click(screen.getByText("Need a different way to start?"));
    await user.click(button("Make the entry smaller"));
    await user.type(screen.getByLabelText("Small action"), "Draw one corner");
    await user.type(screen.getByLabelText("Observable stopping point"), "One corner visible");
    await user.click(button("Use this smaller entry"));
    expect(screen.getByText("Draw one corner")).toBeVisible();
    await user.click(button("Project flow"));
    await user.click(control("Make current"));
    const displaced = { ...first, id: current.id, description: base.actions[0].description, stop_condition: base.actions[0].stop_condition };
    saved({ ...withSteps({ ...current, id: first.id }, displaced),
      actions: [{ ...base.actions[0], revision: 2, description: first.description, stop_condition: first.stop_condition }] });
    await user.click(control("Confirm switch"));
    await user.click(control("Close project flow"));
    expect(screen.getByRole("heading", { name: first.description })).toBeVisible();
    expect(screen.queryByText("Draw one corner")).toBeNull();
    await user.click(button("Make the entry smaller"));
    expect(screen.getByLabelText("Small action")).toHaveValue("");
    expect(screen.getByLabelText("Observable stopping point")).toHaveValue("");
  });

  it("keeps an open smaller-entry draft for copying after a background switch without applying it to the new action", async () => {
    const start = { ...withSteps(first), study: { ...base.study, opportunities: [{ ...opportunity, manifest_id: null }] } };
    const user = await open(start);
    await user.click(control("Close project flow"));
    await user.click(screen.getByText("Need a different way to start?"));
    await user.click(button("Make the entry smaller"));
    await user.type(screen.getByLabelText("Small action"), "Draw one corner");
    await user.type(screen.getByLabelText("Observable stopping point"), "One corner visible");
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...start, generation: id(501),
      flow: { steps: [{ ...current, id: first.id }], references: [] },
      actions: [{ ...base.actions[0], revision: 2, description: first.description, stop_condition: first.stop_condition }] });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByLabelText("Small action")).toHaveValue("Draw one corner");
    const submit = button("Use this smaller entry");
    expect(submit).toBeDisabled();
    fireEvent.submit(submit.closest("form")!);
    expect(screen.queryByLabelText("Temporary smaller entry")).toBeNull();
    await user.click(button("Cancel smaller entry"));
    await user.click(button("Make the entry smaller"));
    expect(screen.getByLabelText("Small action")).toHaveValue("");
    expect(button("Use this smaller entry")).toBeEnabled();
  });

  it("stores inert references and asks before removing the selected entry", async () => {
    const user = await open();
    await user.click(control("Add reference")); input("Reference label", reference.label); input("Location or source", reference.location);
    saved({ ...base, flow: { steps: [], references: [reference] } });
    await user.click(control("Save reference"));
    expect(dialog().getByText(reference.location)).toBeVisible(); expect(dialog().queryByRole("link")).toBeNull();
    const next = { ...reference, location: "<a href='https://example.invalid'>Example</a>" };
    saved({ ...base, flow: { steps: [], references: [next] } }, id(401));
    await user.click(control("Edit reference")); input("Location or source", next.location);
    await user.click(control("Save reference"));
    expect(dialog().getByText(next.location)).toBeVisible(); expect(dialog().queryByRole("link")).toBeNull();
    await user.click(control("Remove reference")); expect(control("Cancel")).toHaveFocus();
    await user.click(control("Cancel")); expect(api.changeFlow).toHaveBeenCalledTimes(2);
    saved(base, id(402)); await user.click(control("Remove reference")); await user.click(control("Confirm removal"));
    expect(dialog().queryByText(next.location)).toBeNull();
    expect(vi.mocked(api.changeFlow).mock.calls.map(([input]) => input.change)).toEqual([
      { kind: "add_reference", label: reference.label, location: reference.location },
      { kind: "edit_reference", reference_id: reference.id, label: reference.label, location: next.location },
      { kind: "remove_reference", reference_id: reference.id },
    ]);
  });

  it("retains a stale draft and refreshes before an explicit retry", async () => {
    const user = await open(withSteps(first));
    const next = { ...first, description: "Draft" };
    vi.mocked(api.changeFlow).mockRejectedValueOnce({ code: "conflict", message: "Records changed." });
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withSteps(first), generation: id(500) });
    await user.click(control("Edit step")); input("Action", next.description); await user.click(control("Save step"));
    expect(control("Save step")).toBeDisabled();
    await user.click(control("Refresh and keep draft"));
    expect(dialog().getByLabelText("Action")).toHaveValue(next.description);
    expect(api.changeFlow).toHaveBeenCalledOnce();
    saved(withSteps(next), id(501)); await user.click(control("Save step"));
    expect(api.changeFlow).toHaveBeenLastCalledWith(expect.objectContaining({ expected_generation: id(500) }));
  });

  it("protects a queued edit when a concurrent switch made its target current", async () => {
    const user = await open(withSteps(first));
    vi.mocked(api.changeFlow).mockRejectedValueOnce({ code: "conflict", message: "Records changed." });
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...withSteps({ ...current, id: first.id }), generation: id(500) });
    await user.click(control("Edit step")); input("Action", "Retain my draft"); await user.click(control("Save step"));
    await user.click(control("Refresh and keep draft"));
    expect(dialog().getByLabelText("Action")).toHaveValue("Retain my draft");
    expect(control("Save step")).toBeDisabled();
    await user.click(control("Cancel")); await user.click(control("Discard draft"));
    expect(api.changeFlow).toHaveBeenCalledOnce();
  });

  it.each(["queued", "current"])("checks for a matching %s step after a lost reply and prevents a second save", async (where) => {
    const user = await open();
    vi.mocked(api.changeFlow).mockRejectedValueOnce(new Error("Response lost"));
    const refreshed = where === "queued" ? withSteps(first) : {
      ...withSteps({ ...current, id: first.id }),
      actions: [{ ...base.actions[0], revision: 2, description: first.description, stop_condition: first.stop_condition }],
    };
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...refreshed, generation: id(500) });
    await user.click(control("Add step")); input("Action", first.description); input("Stop condition", first.stop_condition);
    await user.click(control("Save step")); await user.click(control("Refresh and keep draft"));
    expect(dialog().getByRole("status")).toHaveTextContent("matching entry");
    expect(control("Save step")).toBeDisabled();
    fireEvent.submit(control("Save step").closest("form")!);
    expect(api.changeFlow).toHaveBeenCalledOnce();
  });

  it.each(["ordinary", "advanced"])("keeps a draft for the old action out of a new %s opportunity", async (mode) => {
    const start = { ...withSteps(first), study: { ...base.study, epochs: [epoch], opportunities: [{ ...opportunity, manifest_id: null }] } };
    const user = await open(start);
    await user.click(control("Close project flow"));
    await user.click(screen.getByText("Work opportunities"));
    await user.click(await screen.findByRole("button", { name: "Plan an opportunity" }));
    if (mode === "advanced") await user.click(button("Advanced schedule and study options"));
    const field = screen.getByLabelText(/What observable first action/);
    fireEvent.change(field, { target: { value: "Mark the first position" } });
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...start, generation: id(501),
      flow: { steps: [{ ...current, id: first.id }], references: [] },
      actions: [{ ...base.actions[0], revision: 2, description: first.description, stop_condition: first.stop_condition }] });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(field).toHaveValue("Mark the first position");
    const submit = button("Confirm opportunity");
    expect(submit).toBeDisabled();
    fireEvent.submit(submit.closest("form")!);
    expect(api.planOpportunity).not.toHaveBeenCalled();
    expect(api.planOrdinaryOpportunity).not.toHaveBeenCalled();
  });

  it.each(["Work", "checkpoint"])("prevents an older %s draft overwriting a switched action on background refresh", async (kind) => {
    const start = { ...base, study: { ...base.study, opportunities: [{ ...opportunity, manifest_id: null }] } };
    const user = await open(start);
    await user.click(control("Close project flow"));
    const work = kind === "Work";
    await user.click(button(work ? "Edit next action and note" : "Save where I stopped"));
    const field = screen.getByLabelText(work ? "Next action: what will you do?" : "What changed?");
    fireEvent.change(field, { target: { value: "Retain my text" } });
    expect(button("Project flow")).toBeDisabled();
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...start, generation: id(501),
      actions: [{ ...base.actions[0], revision: 2, description: "Review the new drawing" }] });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    const submit = button(work ? "Save next action and note" : "Save checkpoint");
    expect(field).toHaveValue("Retain my text");
    expect(submit).toBeDisabled(); fireEvent.submit(submit.closest("form")!);
    expect(api.saveWork).not.toHaveBeenCalled(); expect(api.recordCheckpoint).not.toHaveBeenCalled();
  });
});
