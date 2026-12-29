import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import * as api from "../../platform/client";
import { id, progressWorkspace, timestamp } from "../../progress/__tests__/fixtures";
import { opportunity } from "../../study/__tests__/fixtures";

vi.mock("../../platform/client", async (load) => ({
  ...await load<typeof api>(), loadWorkspace: vi.fn(), backupStatus: vi.fn(),
  changeFlow: vi.fn(), saveWork: vi.fn(), recordCheckpoint: vi.fn(), selectObjective: vi.fn(),
}));

const checkpoint: api.WorkCheckpoint = {
  id: id(201), command_id: id(202), sequence: 1, objective_id: id(2), provenance: "self_report", recorded_at: timestamp,
  note: "Marked the first position.", reference: "Private checkpoint attachment", resumption_note: "Private checkpoint reminder",
  action_id: id(3), action_revision: 1, description: "Previous action", stop_condition: "Previous stop",
  supersedes: null, correction_reason: null,
};
const metadata = { revision: 1, created_at: timestamp, updated_at: timestamp, objective_id: id(2) };
const reference = { ...metadata, id: id(301), label: "Seed diagram", location: "file:///synthetic/seeds.md" };
const other = { ...metadata, id: id(302), label: "Private notes", location: "Private shelf" };
const base: api.Workspace = {
  ...progressWorkspace,
  daily: { ...progressWorkspace.daily, checkpoints: [checkpoint] },
  notes: [{ ...metadata, id: id(4), text: "Private resumption note" }],
  flow: { steps: [], references: [reference, other] },
};
const title = "Copy project context";
const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
const control = (name: string) => dialog().getByRole("button", { name });
const constraints = () => dialog().getByRole("textbox", { name: /constraints/i });
const checkpointChoice = () => dialog().getByRole("combobox");
const seedDiagram = () => dialog().getByRole("checkbox", { name: /Seed diagram/ });
const preview = () => dialog().getByRole("textbox", { name: /preview/i }) as HTMLTextAreaElement;

async function open(workspace = base) {
  vi.mocked(api.loadWorkspace).mockResolvedValue(workspace);
  const user = userEvent.setup({ delay: null });
  // user-event installs a clipboard stub in jsdom. Control its promises explicitly.
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const read = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("");
  render(<App />);
  const launcher = await screen.findByRole("button", { name: title });
  await user.click(launcher);
  return { user, launcher, write, read };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.backupStatus).mockResolvedValue({ state: "ready", latest_successful_day: null, snapshot_count: 0, warning: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Copy project context", () => {
  it("offers handoff only after the focused objective has a saved action", async () => {
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...progressWorkspace, actions: [] });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Add next action" })).toBeVisible();
    expect(screen.queryByRole("button", { name: title })).toBeNull();
  });

  it("keeps preview separate from copying and out of other Work drafts", async () => {
    const { user, launcher, write, read } = await open();
    expect(screen.getByRole("dialog", { name: title })).toBeVisible();
    expect(screen.getByRole("main", { hidden: true })).toHaveAttribute("inert");
    fireEvent.keyDown(window, { key: " ", code: "Space", ctrlKey: true, shiftKey: true });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(dialog().queryByRole("button", { name: "Copy to clipboard" })).toBeNull();
    control("Preview context").focus();
    await user.keyboard("{Enter}");
    const field = preview();
    expect(field.readOnly).toBe(true);
    await waitFor(() => expect(field).toHaveFocus());
    await user.tab();
    expect(control("Edit selection")).toHaveFocus();
    expect(field.value).toContain(base.objectives[0].title);
    expect(field.value).toContain(base.actions[0].description);
    expect(field.value).toContain(base.actions[0].stop_condition);
    expect(field.value).not.toMatch(/Private|Seed diagram|Marked the first position|Sample garden/);
    expect(write).not.toHaveBeenCalled();
    await user.click(control("Close"));
    await waitFor(() => expect(launcher).toHaveFocus());
    await user.click(button("Edit next action and note"));
    expect(launcher).toBeDisabled();
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("does not turn a repeated preview click into a clipboard write", async () => {
    const { user, write } = await open();
    await user.dblClick(control("Preview context"));
    expect(preview()).toBeVisible();
    await act(async () => { fireEvent.click(control("Copy to clipboard"), { detail: 2 }); });
    expect(write).not.toHaveBeenCalled();
  });

  it("copies only the last reviewed selection once, waits for confirmation and forgets it on close", async () => {
    const { user, write, read, launcher } = await open();
    await user.selectOptions(checkpointChoice(), checkpoint.id);
    await user.type(constraints(), "Keep the outer border");
    await user.click(seedDiagram());
    await user.click(control("Preview context"));
    expect(preview().value).toContain("Keep the outer border");
    await user.click(control("Edit selection"));
    expect(seedDiagram()).toBeChecked();
    expect(checkpointChoice()).toHaveValue(checkpoint.id);
    fireEvent.change(constraints(), { target: { value: "Keep two rows\nUse <b>plain text</b>" } });
    await user.click(control("Preview context"));
    const reviewed = preview().value;
    for (const text of [checkpoint.note, reference.label, reference.location, "Keep two rows", "Use <b>plain text</b>"]) {
      expect(reviewed).toContain(text);
    }
    expect(reviewed).not.toMatch(/Private|Previous|outer border/);
    expect(dialog().queryByRole("link")).toBeNull();
    expect(write).not.toHaveBeenCalled();
    let finish!: () => void;
    write.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const copy = control("Copy to clipboard");
    await user.dblClick(copy);
    expect(write).toHaveBeenCalledExactlyOnceWith(reviewed);
    expect(dialog().queryByText("Copied to clipboard.")).toBeNull();
    await act(async () => finish());
    expect(dialog().getByText("Copied to clipboard.")).toBeVisible();
    await user.click(control("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(launcher);
    expect(seedDiagram()).not.toBeChecked();
    expect(checkpointChoice()).toHaveValue("");
    expect(constraints()).toHaveValue("");
    expect(read).not.toHaveBeenCalled();
    for (const mutation of [api.saveWork, api.recordCheckpoint, api.changeFlow, api.selectObjective]) {
      expect(mutation).not.toHaveBeenCalled();
    }
  });

  it("selects the same preview for manual copy after a rejected write and supports retry", async () => {
    const { user, write } = await open();
    write.mockRejectedValueOnce(new Error("Private platform error"));
    await user.click(control("Preview context"));
    const reviewed = preview().value;
    await user.click(control("Copy to clipboard"));
    expect(dialog().getByText(/Ctrl\+C/i)).toBeVisible();
    expect(dialog().queryByText(/Private platform error|Copied to clipboard\./)).toBeNull();
    await waitFor(() => expect(preview()).toHaveFocus());
    expect(preview().selectionStart).toBe(0);
    expect(preview().selectionEnd).toBe(reviewed.length);
    await user.click(control("Copy to clipboard"));
    expect(write.mock.calls).toEqual([[reviewed], [reviewed]]);
    expect(dialog().getByText("Copied to clipboard.")).toBeVisible();
  });

  it("guards unsent constraints on Escape and discards them only after confirmation", async () => {
    const { user, launcher, write } = await open();
    await user.type(constraints(), "Keep this draft");
    await user.keyboard("{Escape}");
    await user.click(control("Keep editing"));
    expect(constraints()).toHaveValue("Keep this draft");
    await user.click(control("Close"));
    await user.click(control("Discard draft"));
    await user.click(launcher);
    expect(constraints()).toHaveValue("");
    expect(write).not.toHaveBeenCalled();
  });

  it("rejects overlong constraints without silently truncating the draft", async () => {
    const { user, write } = await open();
    const draft = "🌱".repeat(2001);
    fireEvent.change(constraints(), { target: { value: draft } });
    await user.click(control("Preview context"));
    expect(constraints()).toHaveValue(draft);
    expect(dialog().queryByRole("button", { name: "Copy to clipboard" })).toBeNull();
    fireEvent.change(constraints(), { target: { value: "🌱".repeat(2000) } });
    await user.click(control("Preview context"));
    expect(preview().value).toContain("🌱".repeat(2000));
    expect(write).not.toHaveBeenCalled();
  });

  it("requires a fresh selection when a saved reference changes under the same ID", async () => {
    const { user, write } = await open();
    await user.click(seedDiagram());
    await user.selectOptions(checkpointChoice(), checkpoint.id);
    await user.type(constraints(), "Keep this draft");
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...base, generation: id(501),
      flow: { steps: [], references: [{ ...reference, location: "New location", revision: 2 }, other] } });
    await user.click(control("Preview context"));
    await user.click(control("Refresh context"));
    expect(seedDiagram()).not.toBeChecked();
    expect(checkpointChoice()).toHaveValue("");
    expect(constraints()).toHaveValue("Keep this draft");
    await user.click(control("Preview context"));
    expect(preview().value).not.toMatch(/Seed diagram|New location|Marked the first position/);
    expect(preview().value).toContain("Keep this draft");
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps the draft without offering a stale copy when the workspace check fails", async () => {
    const { user, write } = await open();
    await user.type(constraints(), "Allow two rows");
    vi.mocked(api.loadWorkspace).mockRejectedValueOnce(new Error("Unavailable"));
    await user.click(control("Preview context"));
    expect(dialog().getByRole("alert")).toBeVisible();
    expect(dialog().queryByRole("button", { name: "Copy to clipboard" })).toBeNull();
    expect(constraints()).toHaveValue("Allow two rows");
    expect(write).not.toHaveBeenCalled();
  });

  it("never substitutes a changed reference between preview and copy, even with identical record metadata", async () => {
    const { user, write } = await open();
    await user.click(seedDiagram());
    await user.click(control("Preview context"));
    expect(preview().value).toContain(reference.location);
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...base, flow: {
      steps: [], references: [{ ...reference, location: "Replaced location" }, other],
    } });
    await user.click(control("Copy to clipboard"));
    expect(write).not.toHaveBeenCalled();
    expect(dialog().queryByRole("button", { name: "Copy to clipboard" })).toBeNull();
    await user.click(control("Refresh context"));
    expect(seedDiagram()).not.toBeChecked();
    await user.click(control("Preview context"));
    expect(preview().value).not.toMatch(/Seed diagram|Replaced location/);
  });

  it("focuses newly shown references and previews only keyboard selections without requiring a checkpoint", async () => {
    const references = Array.from({ length: 21 }, (_, n) => ({ ...reference, id: id(600 + n), label: "Sketch " + (n + 1), location: "Page " + (n + 1) }));
    const { user, write } = await open({ ...progressWorkspace, flow: { steps: [], references } });
    expect(dialog().queryByRole("combobox")).toBeNull();
    expect(dialog().getAllByRole("checkbox")).toHaveLength(10);
    control("Show more references").focus();
    await user.keyboard("{Enter}");
    expect(dialog().getByRole("checkbox", { name: /Sketch 11/ })).toHaveFocus();
    await user.keyboard(" ");
    control("Show more references").focus();
    await user.keyboard("{Enter}");
    expect(dialog().getByRole("checkbox", { name: /Sketch 21/ })).toHaveFocus();
    await user.tab();
    expect(control("Preview context")).toHaveFocus();
    await user.click(control("Preview context"));
    expect(preview().value).toContain("Sketch 11\n    Page 11");
    expect(preview().value).not.toMatch(/Sketch 10|Sketch 21|Recent checkpoint/);
    expect(write).not.toHaveBeenCalled();
  });

  it("blocks copying an old preview if focus disappears during a background refresh", async () => {
    const start = { ...base, study: { ...base.study, opportunities: [{ ...opportunity, manifest_id: null }] } };
    const { user, write } = await open(start);
    await user.click(control("Preview context"));
    const copy = control("Copy to clipboard");
    vi.mocked(api.loadWorkspace).mockResolvedValue({ ...start, generation: id(502), selected_objective_id: null });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    const available = screen.queryByRole("button", { name: "Copy to clipboard" });
    if (available) expect(available).toBeDisabled();
    fireEvent.click(copy);
    expect(write).not.toHaveBeenCalled();
    expect(api.selectObjective).not.toHaveBeenCalled();
  });
});
