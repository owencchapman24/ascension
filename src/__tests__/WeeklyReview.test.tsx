import { invoke } from "@tauri-apps/api/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { Workspace } from "../platform/client";
import { emptyProgress, id, progressWorkspace } from "../progress/__tests__/fixtures";
import { studyWorkspace } from "../study/__tests__/fixtures";
import { entry, weekly } from "../work/__tests__/routineFixtures";
import { fundedWorld, validPreview } from "../world/__tests__/fixtures";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => true }));

const button = (name: string) => screen.getByRole("button", { name });
const review = () => screen.getByRole("dialog", { name: "Weekly review" });
const commands = () => vi.mocked(invoke).mock.calls.map(([name]) => name);

async function start(workspace: Workspace = progressWorkspace) {
  vi.mocked(invoke).mockImplementation(async name => {
    switch (name) {
      case "load_workspace": return workspace;
      case "backup_status": return { state: "ready", latest_successful_day: null, snapshot_count: 0, warning: null };
      case "load_world": return fundedWorld;
      case "preview_world": return validPreview;
      default: throw new Error("Unexpected command " + name);
    }
  });
  const user = userEvent.setup({ delay: null });
  render(<App />);
  // Finish the initial backup read before assigning a one-shot command mock.
  await screen.findByText("Latest automatic recovery copy: available.");
  const launcher = button("Weekly review");
  return { user, launcher };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 30, 10));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Weekly review from Work", () => {
  it("opens without a project and keeps keyboard navigation separate from Quick capture", async () => {
    const { user, launcher } = await start({ ...progressWorkspace, projects: [], objectives: [], actions: [],
      daily: { checkpoints: [], commands: [], objectives: [] }, progress: emptyProgress, selected_objective_id: null });
    const capture = button("Quick capture");
    expect(screen.queryByRole("dialog")).toBeNull();
    launcher.focus();
    await user.keyboard("{Enter}");
    expect(button("Close review")).toHaveFocus();
    expect(screen.getByRole("main", { hidden: true })).toHaveAttribute("inert");
    expect(capture).toBeDisabled();
    expect(button("Next week")).toBeDisabled();
    await user.click(button("Previous week"));
    await user.click(button("This week"));
    fireEvent.keyDown(window, { key: " ", code: "Space", ctrlKey: true, shiftKey: true });
    expect(screen.getAllByRole("dialog")).toEqual([review()]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(launcher).toHaveFocus());
    expect(screen.getByRole("main")).not.toHaveAttribute("inert");
    expect(capture).toBeEnabled();
    fireEvent.keyDown(window, { key: " ", code: "Space", ctrlKey: true, shiftKey: true });
    expect(screen.getByRole("dialog", { name: "Quick capture" })).toBeVisible();
    expect(launcher).toBeDisabled();
    expect(commands()).toEqual(["load_workspace", "backup_status"]);
  });

  it("cannot interrupt a Work draft, a discard decision or a pending desktop operation", async () => {
    const { user, launcher } = await start();
    let finish!: () => void;
    vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(null); }));
    await user.click(button("Export records"));
    expect(launcher).toBeDisabled();
    await act(async () => finish());
    expect(launcher).toBeEnabled();
    await user.click(button("Edit next action and note"));
    const field = screen.getByLabelText("Next action: what will you do?");
    await user.type(field, " unfinished");
    expect(launcher).toBeDisabled();
    await user.click(button("Cancel editing"));
    expect(screen.getByRole("dialog", { name: "Keep your unsaved draft?" })).toBeVisible();
    expect(launcher).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(field).toHaveValue(progressWorkspace.actions[0].description + " unfinished");
    expect(commands()).toEqual(["load_workspace", "backup_status", "export_workspace"]);
  });

  it("uses the latest saved workspace during a study without changing focus or issuing commands", async () => {
    const workspace = { ...studyWorkspace, routines: { definitions: [weekly], occurrences: [entry(weekly)] } };
    const { user, launcher } = await start(workspace);
    await user.click(launcher);
    await user.click(button("Routine activity"));
    expect(review()).toHaveTextContent(weekly.title);
    await user.click(button("Current priorities"));
    expect(review()).toHaveTextContent(workspace.actions[0].description);
    expect(review()).not.toHaveTextContent(workspace.study.opportunities[0].meaningful_start);
    expect(commands()).toEqual(["load_workspace", "backup_status"]);

    const updated = { ...workspace.actions[0], description: "Mark the new plot", revision: 2 };
    vi.mocked(invoke).mockResolvedValueOnce({ ...workspace, actions: [updated], generation: id(420) });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(review()).toHaveTextContent(updated.description);
    expect(review()).not.toHaveTextContent(workspace.actions[0].description);
    await user.click(within(review()).getByRole("button", { name: "Close review" }));
    expect(screen.getByLabelText("Parent objective")).toHaveValue(workspace.selected_objective_id);
    expect(screen.getByRole("heading", { name: updated.description })).toBeVisible();
    expect(commands()).toEqual(["load_workspace", "backup_status", "load_workspace", "backup_status"]);
  });

  it("preserves an unrelated layout preview through review and return to Work", async () => {
    const { user } = await start();
    await user.click(button("World"));
    expect(screen.queryByRole("button", { name: "Weekly review" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Reconfigure" }));
    await user.click(button("Remove Survey Lodge 1"));
    await waitFor(() => expect(button("Save free layout")).toBeEnabled());
    await user.click(button("Work"));
    const before = commands();
    await user.click(button("Weekly review"));
    await user.click(button("Current priorities"));
    await user.keyboard("{Escape}");
    expect(commands()).toEqual(before);
    await user.click(button("Resume layout draft"));
    await waitFor(() => expect(button("Save free layout")).toBeEnabled());
    expect(screen.queryByRole("button", { name: "Remove Survey Lodge 1" })).toBeNull();
    expect(commands()).not.toContain("world_command");
  });
});
