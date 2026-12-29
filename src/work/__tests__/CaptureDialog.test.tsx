import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import * as api from "../../platform/client";
import { id, progressWorkspace, timestamp } from "../../progress/__tests__/fixtures";
import { opportunity } from "../../study/__tests__/fixtures";

vi.mock("../../platform/client", async (load) => ({
  ...await load<typeof api>(), loadWorkspace: vi.fn(), backupStatus: vi.fn(), createCapture: vi.fn(),
  updateCapture: vi.fn(), promoteCapture: vi.fn(), selectObjective: vi.fn(), createObjective: vi.fn(), createProject: vi.fn(),
}));

const original = "Compare the seed packets";
const capture: api.Capture = {
  create_command_id: id(83), promotion_command_id: null,
  id: id(100), original_text: original, text: original, created_at: timestamp, updated_at: timestamp, revision: 1,
  completed: false, archived: false, linked_objective_id: null, promoted_objective_id: null,
};
const workspace: api.Workspace = { ...progressWorkspace, inbox: { captures: [capture], commands: [] } };
const noProject: api.Workspace = { ...workspace, selected_objective_id: null, projects: [], objectives: [], actions: [],
  daily: { objectives: [], checkpoints: [], commands: [] } };
const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
const action = (name: string) => dialog().getByRole("button", { name });
const shortcut = () => fireEvent.keyDown(document.activeElement ?? window, { key: " ", ctrlKey: true, shiftKey: true });
async function open(start = workspace) {
  vi.mocked(api.loadWorkspace).mockResolvedValue(start);
  render(<App />);
  await screen.findByRole("button", { name: "Quick capture" });
  return userEvent.setup({ delay: null });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.backupStatus).mockResolvedValue({ state: "ready", latest_successful_day: null, snapshot_count: 0, warning: null });
});
afterEach(cleanup);

describe("Quick capture", () => {
  it("accepts a thought without setup, waits for the commit and returns keyboard focus", async () => {
    let finish!: (result: api.CaptureResult) => void;
    vi.mocked(api.createCapture).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const user = await open(noProject);
    const launcher = button("Quick capture");
    launcher.focus(); await user.keyboard("{Enter}");
    const field = dialog().getByRole("textbox");
    expect(field).toHaveFocus();
    await user.keyboard("  See new labels  {Enter}{Enter}");
    expect(api.createCapture).toHaveBeenCalledTimes(1);
    expect(api.createCapture).toHaveBeenCalledWith({ expected_generation: workspace.generation, command_id: expect.stringMatching(/^[0-9a-f-]{36}$/), text: "  See new labels  " });
    expect(screen.queryByText("Capture saved on this device.")).not.toBeInTheDocument();
    expect(field).toHaveValue("  See new labels  ");
    const created = { ...capture, id: id(101), original_text: "  See new labels  ", text: "  See new labels  " };
    await act(async () => finish({ capture: created, workspace: { ...noProject, inbox: { captures: [created], commands: [] } } }));
    expect(await screen.findByText("Capture saved on this device.")).toBeVisible();
    await waitFor(() => expect(launcher).toHaveFocus());
    await user.keyboard("{Enter}"); expect(dialog().getByRole("textbox")).toHaveValue("");
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it("keeps the exact draft and request for retries when the response is lost", async () => {
    vi.mocked(api.createCapture).mockRejectedValueOnce(new Error("Response interrupted.")).mockResolvedValue({ capture, workspace });
    const user = await open({ ...workspace, study: { ...workspace.study, opportunities: [{ ...opportunity, manifest_id: null }] } });
    shortcut();
    await user.keyboard(original + "{Enter}");
    expect(dialog().getByRole("alert")).toHaveTextContent("Save unconfirmed");
    expect(dialog().getByRole("textbox")).toHaveValue(original);
    expect(dialog().getByRole("textbox")).toHaveAttribute("readonly");
    const first = structuredClone(vi.mocked(api.createCapture).mock.calls[0][0]);
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...workspace, generation: id(190), selected_objective_id: null });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByLabelText("Parent objective")).toHaveValue("");
    expect(dialog().getByRole("textbox")).toHaveValue(original);
    await user.click(action("Retry same request"));
    expect(vi.mocked(api.createCapture).mock.calls[1][0]).toEqual(first);
    await screen.findByText("Capture saved on this device.");
  });

  it("protects a draft on Escape and leaves other editors and dialogs in control of the keyboard", async () => {
    const user = await open();
    const launcher = button("Work");
    launcher.focus(); shortcut();
    const field = dialog().getByRole("textbox");
    expect(field).toHaveFocus(); shortcut();
    await user.tab({ shift: true }); expect(action("Cancel")).toHaveFocus();
    await user.tab(); expect(field).toHaveFocus();
    await user.keyboard("Keep this{Escape}");
    expect(action("Keep editing")).toHaveFocus();
    shortcut(); await user.keyboard("{Enter}");
    expect(dialog().getByRole("textbox")).toHaveValue("Keep this");
    expect(dialog().getByRole("textbox")).toHaveFocus();
    await user.keyboard("{Escape}"); await user.click(action("Discard draft"));
    await waitFor(() => expect(launcher).toHaveFocus());
    await user.click(button("Edit next action and note"));
    shortcut();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Next action: what/)).toHaveFocus();
    expect(api.createCapture).not.toHaveBeenCalled();
  });

  it("validates Unicode length, blank text and null characters without losing a draft", async () => {
    const user = await open(); shortcut();
    const field = dialog().getByRole("textbox");
    for (const text of ["   ", "bad\0value", "🌱".repeat(1001)]) {
      fireEvent.change(field, { target: { value: text } }); await user.click(action("Save capture"));
      expect(dialog().getByRole("alert")).toBeVisible();
      expect(field).toHaveFocus(); expect(field).toHaveValue(text);
    }
    expect(api.createCapture).not.toHaveBeenCalled();
    vi.mocked(api.createCapture).mockResolvedValue({ capture, workspace });
    fireEvent.change(field, { target: { value: "🌱".repeat(1000) } }); await user.keyboard("{Enter}");
    expect(api.createCapture).toHaveBeenCalledOnce();
  });

  it("refreshes stale records with the draft intact and requires another deliberate save", async () => {
    const user = await open();
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...workspace, generation: id(111) });
    vi.mocked(api.createCapture).mockRejectedValueOnce({ code: "conflict", message: "Saved records changed." }).mockResolvedValue({ capture, workspace });
    shortcut(); await user.keyboard(original + "{Enter}");
    expect(action("Save capture")).toBeDisabled();
    await user.click(action("Refresh and keep draft"));
    expect(dialog().getByRole("textbox")).toHaveValue(original);
    expect(api.createCapture).toHaveBeenCalledOnce();
    await user.click(action("Save capture"));
    const [first, second] = vi.mocked(api.createCapture).mock.calls;
    expect(second[0].command_id).not.toBe(first[0].command_id);
    expect(second[0].expected_generation).toBe(id(111));
  });
});

describe("Inbox", () => {
  it("limits the initial list and searches beyond the current page", async () => {
    const captures = Array.from({ length: 26 }, (_, index) => ({ ...capture, id: id(400 + index), text: "Packet " + index }));
    const user = await open({ ...workspace, inbox: { captures, commands: [] } });
    await user.click(button("Inbox"));
    expect(dialog().getAllByRole("listitem")).toHaveLength(25);
    await user.click(action("Show more"));
    expect(dialog().getAllByRole("listitem")).toHaveLength(26);
    await user.selectOptions(dialog().getByLabelText("Show"), "all");
    expect(dialog().queryByText("Packet 25")).toBeNull();
    await user.type(dialog().getByLabelText("Search captures"), "packet 25");
    expect(dialog().getByText("Packet 25")).toBeVisible();
  });

  it("orders open items by time and identity and searches across original and current text in explicit filters", async () => {
    const user = await open({ ...workspace, inbox: { commands: [], captures: [
      { ...capture, id: id(102), text: "Second" }, capture,
      { ...capture, id: id(103), text: "Newest", created_at: "2026-10-20T12:00:00.000Z" },
      { ...capture, id: id(104), text: "Pruned basil", completed: true },
      { ...capture, id: id(105), text: "Old labels", archived: true },
      { ...capture, id: id(106), text: "Keep a map", linked_objective_id: id(2) },
    ] } });
    await user.click(button("Inbox"));
    const search = dialog().getByLabelText("Search captures"), filter = dialog().getByLabelText("Show");
    expect(search).toHaveFocus();
    expect(dialog().getAllByRole("listitem").map((item) => item.dataset.captureId)).toEqual([id(103), id(100), id(102)]);
    await user.type(search, "PRUNED");
    expect(dialog().getByText("No matching captures.")).toBeVisible();
    await user.selectOptions(filter, "completed");
    expect(dialog().getByText("Pruned basil")).toBeVisible();
    await user.clear(search); await user.type(search, "PaCkeTs");
    await user.selectOptions(filter, "archived");
    expect(dialog().getByText("Old labels")).toBeVisible();
    expect(dialog().getByText("Original · " + original)).toBeVisible();
    await user.selectOptions(filter, "organized");
    expect(dialog().getByText("Keep a map")).toBeVisible();
    expect(api.updateCapture).not.toHaveBeenCalled();
  });

  it("edits, completes, reopens and archives without confusing archive with completion", async () => {
    const user = await open(); await user.click(button("Inbox"));
    const edited = { ...capture, text: "Read the labels" };
    const report = (item: api.Capture, generation: string) => vi.mocked(api.updateCapture).mockResolvedValueOnce({
      capture: item, workspace: { ...workspace, generation, inbox: { captures: [item], commands: [] } },
    });
    report(edited, id(201)); report({ ...edited, completed: true }, id(202)); report(edited, id(203));
    report({ ...edited, archived: true }, id(204)); report(edited, id(205));
    await user.click(action("Edit"));
    const field = dialog().getByLabelText("Capture text");
    await user.clear(field); await user.type(field, edited.text + "{Enter}");
    expect(dialog().getByText("Original · " + original)).toBeVisible();
    await user.click(action("Mark done"));
    expect(dialog().getByText("Nothing waiting to be organized.")).toBeVisible();
    const filter = dialog().getByLabelText("Show");
    await user.selectOptions(filter, "completed"); await user.click(action("Reopen"));
    await user.selectOptions(filter, "inbox"); await user.click(action("Archive"));
    await user.selectOptions(filter, "archived"); expect(dialog().queryByText(/· Done/)).toBeNull();
    await user.click(action("Restore")); await user.selectOptions(filter, "inbox");
    expect(dialog().getByText(edited.text)).toBeVisible();
    expect(vi.mocked(api.updateCapture).mock.calls.map(([input]) => input)).toEqual([
      { kind: "edit", text: edited.text }, { kind: "complete", completed: true }, { kind: "complete", completed: false },
      { kind: "archive", archived: true }, { kind: "archive", archived: false },
    ].map((change, index) => ({ expected_generation: index ? id(200 + index) : workspace.generation, capture_id: capture.id, change })));
    expect(api.promoteCapture).not.toHaveBeenCalled();
  });

  it("shows a contextual link without changing focus and allows unlinking", async () => {
    const user = await open();
    const linked = { ...capture, linked_objective_id: id(2) };
    vi.mocked(api.updateCapture).mockResolvedValueOnce({ capture: linked, workspace: { ...workspace, inbox: { captures: [linked], commands: [] } } }).mockResolvedValue({ capture, workspace });
    await user.click(button("Inbox")); await user.click(action("Link"));
    await user.selectOptions(dialog().getByLabelText("Existing objective"), id(2));
    await user.click(action("Link objective"));
    expect(api.updateCapture).toHaveBeenCalledWith({ expected_generation: workspace.generation, capture_id: capture.id, change: { kind: "link", objective_id: id(2) } });
    await user.click(action("Close inbox"));
    await user.click(screen.getByText("Related captures (1)"));
    expect(screen.getByText(original)).toBeVisible();
    expect(screen.getByRole("heading", { name: progressWorkspace.actions[0].description })).toBeVisible();
    await user.click(button("Inbox")); await user.selectOptions(dialog().getByLabelText("Show"), "organized");
    await user.click(action("Unlink"));
    expect(api.updateCapture).toHaveBeenLastCalledWith(expect.objectContaining({ change: { kind: "link", objective_id: null } }));
    expect(api.selectObjective).not.toHaveBeenCalled();
  });

  it("does not replace another window's link after refreshing a stale draft", async () => {
    const start = { ...workspace, objectives: [...workspace.objectives, { ...workspace.objectives[0], id: id(5), title: "Plan pots" }],
      daily: { ...workspace.daily, objectives: [...workspace.daily.objectives, { ...workspace.daily.objectives[0], objective_id: id(5), priority: 1 }] } };
    const user = await open(start);
    await user.click(button("Inbox")); await user.click(action("Link"));
    await user.selectOptions(dialog().getByLabelText("Existing objective"), id(5));
    vi.mocked(api.updateCapture).mockRejectedValueOnce({ code: "conflict", message: "Saved records changed." });
    const linked = { ...capture, linked_objective_id: id(2), revision: 2 };
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...start, generation: id(211), inbox: { captures: [linked], commands: [] } });
    await user.click(action("Link objective")); await user.click(action("Refresh and keep draft"));
    expect(dialog().getByRole("status")).toHaveTextContent("already linked");
    expect(dialog().getByLabelText("Existing objective")).toHaveValue(id(5));
    expect(action("Link objective")).toBeDisabled();
    fireEvent.submit(action("Link objective").closest("form")!);
    expect(api.updateCapture).toHaveBeenCalledOnce();
  });

  it("shows different saved text at the same revision after a restore while keeping the draft", async () => {
    const start = { ...workspace, inbox: { captures: [{ ...capture, revision: 2, text: "Compare packets by size" }], commands: [] } };
    const user = await open(start);
    await user.click(button("Inbox")); await user.click(action("Edit"));
    const field = dialog().getByLabelText("Capture text");
    await user.clear(field); await user.type(field, "Compare by price");
    vi.mocked(api.updateCapture).mockRejectedValueOnce({ code: "conflict", message: "Saved records changed." });
    const restored = { ...capture, revision: 2, text: "Compare packets by color" };
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...workspace, generation: id(212), inbox: { captures: [restored], commands: [] } });
    await user.click(action("Save changes")); await user.click(action("Refresh and keep draft"));
    expect(dialog().getByRole("status")).toHaveTextContent(restored.text);
    expect(field).toHaveValue("Compare by price");
    expect(api.updateCapture).toHaveBeenCalledOnce();
  });

  it("hands off to explicit project creation when there are no projects", async () => {
    const user = await open(noProject);
    await user.click(button("Inbox")); await user.click(action("Promote"));
    await user.click(action("Create a project"));
    await waitFor(() => expect(screen.getByLabelText("Project name")).toHaveFocus());
    expect(api.createProject).not.toHaveBeenCalled();
    expect(api.promoteCapture).not.toHaveBeenCalled();
  });

  it("requires a project and criterion, replays a lost promotion and offers explicit focus", async () => {
    const user = await open();
    const promoted = { ...capture, promoted_objective_id: id(201), promotion_command_id: id(84) };
    const title = "Label packets", criterion = "All ten packets have labels";
    const next: api.Workspace = { ...workspace, generation: id(202), inbox: { captures: [promoted], commands: [] },
      objectives: [...workspace.objectives, { ...workspace.objectives[0], id: id(201), title, criterion }],
      daily: { ...workspace.daily, objectives: [...workspace.daily.objectives, { ...workspace.daily.objectives[0], objective_id: id(201), priority: 1 }] } };
    vi.mocked(api.promoteCapture).mockRejectedValueOnce(new Error("Response lost.")).mockResolvedValue({ capture: promoted, workspace: next });
    vi.mocked(api.selectObjective).mockResolvedValue({ ...next, selected_objective_id: id(201) });
    await user.click(button("Inbox")); await user.click(action("Promote"));
    const field = dialog().getByLabelText("Objective title");
    expect(field).toHaveValue(original);
    await user.click(action("Create objective")); expect(dialog().getByLabelText("Destination project")).toHaveFocus();
    await user.selectOptions(dialog().getByLabelText("Destination project"), id(1));
    await user.clear(field); await user.type(field, title);
    await user.click(action("Create objective"));
    const outcome = dialog().getByLabelText("How will you recognize the outcome?");
    expect(outcome).toHaveValue(""); expect(outcome).toHaveFocus();
    expect(api.promoteCapture).not.toHaveBeenCalled();
    await user.type(outcome, criterion); await user.click(action("Create objective"));
    expect(dialog().getByRole("alert")).toHaveTextContent("Save unconfirmed");
    expect(outcome).toHaveValue(criterion);
    await user.click(action("Cancel")); await user.click(action("Keep editing"));
    expect(action("Retry same request")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(action("Keep editing")).toHaveFocus();
    await user.click(action("Keep editing"));
    const first = structuredClone(vi.mocked(api.promoteCapture).mock.calls[0][0]);
    expect(first).toEqual({ expected_generation: workspace.generation, capture_id: capture.id, command_id: expect.any(String), project_id: id(1), title, criterion });
    await user.click(action("Retry same request"));
    expect(vi.mocked(api.promoteCapture).mock.calls[1][0]).toEqual(first);
    expect(api.createObjective).not.toHaveBeenCalled();
    expect(api.selectObjective).not.toHaveBeenCalled();
    await user.click(action("Focus objective"));
    expect(api.selectObjective).toHaveBeenCalledWith({ expected_generation: next.generation, id: id(201) });
    expect(screen.getByLabelText("Parent objective")).toHaveValue(id(201));
  });
});
