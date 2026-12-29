import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import * as api from "../../platform/client";
import { id, progressWorkspace } from "../../progress/__tests__/fixtures";
import { displayDay } from "../routines";
import { entry, monday, scheduled, today, weekly } from "./routineFixtures";

vi.mock("../../platform/client", async (load) => ({
  ...await load<typeof api>(), loadWorkspace: vi.fn(), backupStatus: vi.fn(), changeRoutine: vi.fn(),
  saveWork: vi.fn(), recordCheckpoint: vi.fn(), acceptProgress: vi.fn(), selectObjective: vi.fn(), changeFlow: vi.fn(),
}));

function state(definitions: api.Routine[] = [], occurrences: api.RoutineOccurrence[] = [], generation = id(99)): api.Workspace {
  return { ...progressWorkspace, generation, routines: { definitions, occurrences } };
}

const dialog = () => within(screen.getByRole("dialog"));
const control = (name: string) => dialog().getByRole("button", { name });
const title = () => dialog().getByLabelText("Routine name");
const fill = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const saved = vi.mocked(api.changeRoutine);

async function open(workspace = state()) {
  vi.mocked(api.loadWorkspace).mockResolvedValue(workspace);
  const user = userEvent.setup({ delay: null });
  render(<App />);
  const launcher = await screen.findByRole("button", { name: "Routines" });
  await user.click(launcher);
  return { user, launcher };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 30, 10, 0));
  vi.mocked(api.backupStatus).mockResolvedValue({ state: "ready", latest_successful_day: null, snapshot_count: 0, warning: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Routines from Work", () => {
  it("can start without a project, keeps the editor keyboard-safe and waits for confirmation", async () => {
    const empty = { ...state(), selected_objective_id: null, projects: [], objectives: [], actions: [] };
    const { user, launcher } = await open(empty);
    expect(screen.getByRole("main", { hidden: true })).toHaveAttribute("inert");
    expect(control("Add routine")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(title()).toHaveFocus();
    fireEvent.keyDown(window, { key: " ", code: "Space", ctrlKey: true, shiftKey: true });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await user.keyboard(scheduled.title);
    for (const day of ["Tuesday", "Thursday", "Saturday", "Sunday"]) await user.click(dialog().getByLabelText(day));
    await user.click(dialog().getByLabelText("Keep one unfinished item open"));
    const schedule: api.RoutineSchedule = { kind: "scheduled", weekdays: [1, 3, 5], keep_open: true };
    let finish!: (value: api.Workspace) => void;
    saved.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await user.click(control("Save routine"));
    expect(control("Save routine")).toBeDisabled();
    expect(saved).toHaveBeenCalledExactlyOnceWith({ expected_generation: empty.generation, expected_date: today,
      change: { kind: "create", title: scheduled.title, schedule } });
    await user.keyboard("{Escape}");
    expect(title()).toHaveValue(scheduled.title);
    expect(dialog().queryByText("Routine saved.")).toBeNull();
    await act(async () => finish({ ...empty, generation: id(101), routines: { definitions: [{ ...scheduled, schedule, starts_on: today }], occurrences: [] } }));
    expect(dialog().getByRole("article", { name: scheduled.title })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(launcher).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Create your first project" }));
    expect(launcher).toBeDisabled();
  });

  it("validates names, days and weekly limits, then protects an unsaved draft", async () => {
    const { user } = await open();
    await user.click(control("Add routine"));
    fill("Routine name", "🌱".repeat(121));
    await user.click(control("Save routine"));
    expect(dialog().getByRole("alert")).toHaveTextContent("120");
    fill("Routine name", "🌱".repeat(120));
    for (const day of dialog().getAllByRole("checkbox").slice(0, 7)) await user.click(day);
    await user.click(control("Save routine"));
    expect(dialog().getByRole("alert")).toHaveTextContent("at least one day");
    await user.click(dialog().getByLabelText("Weekly target"));
    for (const value of ["0", "1.5", "22"]) {
      fill("Times per week", value);
      await user.click(control("Save routine"));
      expect(dialog().getByRole("alert")).toHaveTextContent("1 to 21");
    }
    await user.keyboard("{Escape}");
    expect(control("Keep editing")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(title()).toHaveValue("🌱".repeat(120));
    expect(dialog().getByLabelText("Times per week")).toHaveValue(22);
    await user.click(control("Cancel"));
    await user.click(control("Discard draft"));
    expect(control("Add routine")).toBeEnabled();
    expect(saved).not.toHaveBeenCalled();
  });

  it("records a carried item once, reopens the same date and leaves Work and rewards alone", async () => {
    const held: api.Routine = { ...scheduled, starts_on: monday, schedule: { kind: "scheduled", weekdays: [1], keep_open: true } };
    const { user } = await open(state([held]));
    const first = entry(held, { status: "skipped", period_start: monday });
    const reopened = { ...first, status: "open" as const };
    saved.mockResolvedValueOnce(state([held], [first], id(401)));
    saved.mockResolvedValueOnce(state([held], [reopened], id(402)));
    saved.mockResolvedValueOnce(state([held], [{ ...first, status: "done" }], id(403)));
    expect(dialog().getByText(/Scheduled for/)).toHaveTextContent(displayDay(monday));
    await user.click(control("Skip"));
    expect(dialog().getByText("Skipped")).toBeVisible();
    await user.click(control("Reopen"));
    await user.click(control("Mark done"));
    expect(dialog().getByText("Done")).toBeVisible();
    expect(saved.mock.calls.map(([input]) => input)).toEqual(["skipped", "open", "done"].map((status, i) => ({
      expected_date: today, expected_generation: [id(99), id(401), id(402)][i],
      change: { kind: "record", routine_id: held.id, period_start: monday, slot: 1, status },
    })));
    await user.click(control("Close routines"));
    expect(screen.getByText(progressWorkspace.actions[0].description)).toBeVisible();
    for (const mutation of [api.saveWork, api.selectObjective, api.acceptProgress, api.recordCheckpoint, api.changeFlow]) {
      expect(mutation).not.toHaveBeenCalled();
    }
  });

  it("prevents a double log, honors a frozen weekly target and can undo only the last slot", async () => {
    const edited: api.Routine = { ...weekly, schedule: { kind: "weekly", target: 1 } };
    const first = entry(weekly);
    const second = entry(weekly, { id: id(302), slot: 2 });
    const { user } = await open(state([edited], [first]));
    expect(dialog().getByText("1 of 2 this week")).toBeVisible();
    expect(dialog().getByText(/Next week’s target is 1/)).toBeVisible();
    saved.mockResolvedValueOnce(state([edited], [first, second], id(501)));
    await user.dblClick(control("Log one"));
    expect(saved).toHaveBeenCalledExactlyOnceWith({ expected_generation: id(99), expected_date: today,
      change: { kind: "record", routine_id: weekly.id, period_start: monday, slot: 2, status: "done" } });
    expect(dialog().getByText("2 of 2 this week")).toBeVisible();
    expect(dialog().queryByRole("button", { name: "Log one" })).toBeNull();
    saved.mockResolvedValueOnce(state([edited], [first, { ...second, status: "open" }], id(502)));
    await user.click(control("Undo last"));
    expect(saved).toHaveBeenLastCalledWith({ expected_generation: id(501), expected_date: today,
      change: { kind: "record", routine_id: weekly.id, period_start: monday, slot: 2, status: "open" } });
    expect(control("Log one")).toBeEnabled();
  });

  it("edits and pauses without rewriting weekly history or skipping a week on resume", async () => {
    const records = [entry(weekly)];
    const { user } = await open(state([weekly], records));
    const edited: api.Routine = { ...weekly, title: "Sketch leaves", schedule: { kind: "weekly", target: 5 } };
    await user.click(control("Edit"));
    expect(dialog().queryByLabelText("Scheduled days")).toBeNull();
    fill("Routine name", edited.title);
    fill("Times per week", "5");
    expect(dialog().getByText(/A new target starts next Monday/)).toBeVisible();
    saved.mockResolvedValueOnce(state([edited], records, id(601)));
    await user.click(control("Save routine"));
    expect(saved).toHaveBeenCalledExactlyOnceWith({ expected_generation: id(99), expected_date: today,
      change: { kind: "edit", routine_id: weekly.id, title: edited.title, schedule: edited.schedule } });
    saved.mockResolvedValueOnce(state([{ ...edited, paused: true }], records, id(602)));
    await user.click(control("Pause"));
    expect(dialog().queryByRole("button", { name: "Log one" })).toBeNull();
    await user.click(control("History"));
    expect(dialog().getByRole("listitem")).toHaveTextContent(weekly.title);
    expect(dialog().getByRole("listitem")).toHaveTextContent("1 of 2");
    expect(dialog().queryByText(edited.title)).toBeNull();
    await user.click(control("Current"));
    saved.mockResolvedValueOnce(state([edited], records, id(603)));
    await user.click(control("Resume"));
    expect(dialog().getByText("1 of 2 this week")).toBeVisible();
    expect(saved.mock.calls.slice(1).map(([input]) => input.change)).toEqual([true, false].map((paused) =>
      ({ kind: "set_paused", routine_id: weekly.id, paused })));
  });

  it("requires a refresh after an uncertain write and refuses to duplicate a saved routine", async () => {
    const { user } = await open();
    await user.click(control("Add routine"));
    fill("Routine name", weekly.title);
    await user.click(dialog().getByLabelText("Weekly target"));
    fill("Times per week", "2");
    saved.mockRejectedValueOnce(new Error("Lost response"));
    await user.click(control("Save routine"));
    expect(dialog().getByRole("alert")).toHaveTextContent("Lost response");
    expect(control("Save routine")).toBeDisabled();
    await waitFor(() => expect(control("Refresh and keep draft")).toHaveFocus());
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce(state([weekly], [], id(801)));
    await user.keyboard("{Enter}");
    expect(title()).toHaveValue(weekly.title);
    await waitFor(() => expect(title()).toHaveFocus());
    expect(dialog().getByText(/routine with this name/)).toBeVisible();
    expect(control("Save routine")).toBeDisabled();
    expect(saved).toHaveBeenCalledOnce();
    expect(saved).toHaveBeenCalledWith({ expected_generation: id(99), expected_date: today,
      change: { kind: "create", title: weekly.title, schedule: weekly.schedule } });
  });

  it("preserves an edit when the same ID has changed and blocks overwriting the newer routine", async () => {
    const { user } = await open(state([weekly]));
    await user.click(control("Edit"));
    fill("Routine name", "A revised sketch");
    saved.mockRejectedValueOnce({ code: "conflict", message: "Review changes." });
    await user.click(control("Save routine"));
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce(state([{ ...weekly, title: "Another sketch" }], [], id(802)));
    await user.click(control("Refresh and keep draft"));
    expect(title()).toHaveValue("A revised sketch");
    expect(dialog().getByRole("alert")).toHaveTextContent(/saved routine changed/);
    expect(control("Save routine")).toBeDisabled();
  });

  it("loads the committed count after a lost response instead of logging twice", async () => {
    const { user } = await open(state([weekly]));
    saved.mockRejectedValueOnce(new Error("Lost response"));
    await user.click(control("Log one"));
    expect(control("Log one")).toBeDisabled();
    vi.mocked(api.loadWorkspace).mockResolvedValueOnce(state([weekly], [entry(weekly)], id(803)));
    await user.click(control("Reload routines"));
    expect(dialog().getByText("1 of 2 this week")).toBeVisible();
    expect(saved).toHaveBeenCalledOnce();
  });

  it("keeps focus inside History when reload removes the retry button", async () => {
    const { user, launcher } = await open(state([weekly]));
    saved.mockRejectedValueOnce(new Error("Lost response"));
    await user.click(control("Log one"));
    await user.click(control("History"));
    await user.click(control("Reload routines"));
    await waitFor(() => expect(control("Current")).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(launcher).toHaveFocus());
    expect(saved).toHaveBeenCalledOnce();
  });

  it("rolls the week forward on focus and catches a date change while editing", async () => {
    const { user } = await open(state([weekly], [entry(weekly)]));
    expect(dialog().getByText("1 of 2 this week")).toBeVisible();
    vi.setSystemTime(new Date(2027, 0, 4, 12));
    fireEvent.focus(window);
    expect(dialog().getByText("0 of 2 this week")).toBeVisible();
    await user.click(control("Edit"));
    fill("Routine name", "Sketch seeds");
    vi.setSystemTime(new Date(2027, 0, 5, 12));
    fireEvent(document, new Event("visibilitychange"));
    expect(control("Save routine")).toBeDisabled();
    await user.click(control("Refresh and keep draft"));
    expect(title()).toHaveValue("Sketch seeds");
    await waitFor(() => expect(title()).toHaveFocus());
    expect(control("Save routine")).toBeEnabled();
    await user.keyboard("{Escape}");
    expect(control("Keep editing")).toHaveFocus();
    expect(saved).not.toHaveBeenCalled();
  });

  it("refreshes the local day on both retry paths even without a window event", async () => {
    const { user } = await open(state([weekly], [entry(weekly)]));
    const conflict = { code: "conflict", message: "The local date changed." };
    vi.setSystemTime(new Date(2027, 0, 4, 12));
    saved.mockRejectedValueOnce(conflict);
    await user.click(control("Log one"));
    await user.click(control("Reload routines"));
    expect(dialog().getByText("0 of 2 this week")).toBeVisible();
    await user.click(control("Edit"));
    fill("Routine name", "Draw a diagram");
    vi.setSystemTime(new Date(2027, 0, 5, 12));
    saved.mockRejectedValueOnce(conflict);
    await user.click(control("Save routine"));
    await user.click(control("Refresh and keep draft"));
    expect(title()).toHaveValue("Draw a diagram");
    saved.mockResolvedValueOnce(state([{ ...weekly, title: "Draw a diagram" }]));
    await user.click(control("Save routine"));
    expect(saved.mock.lastCall?.[0].expected_date).toBe("2027-01-05");
  });

  it("moves keyboard focus to the next page of routines and history", async () => {
    const definitions = Array.from({ length: 21 }, (_, n) => ({ ...scheduled, id: id(n + 100), title: "Plant " + n }));
    const records = definitions.map((routine, n) => entry(routine, { id: id(n + 200) }));
    const { user } = await open(state(definitions, records));
    expect(dialog().getAllByRole("article")).toHaveLength(20);
    await user.click(control("Show more routines"));
    await waitFor(() => expect(dialog().getAllByRole("article")[20]).toHaveFocus());
    await user.click(control("History"));
    expect(dialog().getAllByRole("listitem")).toHaveLength(20);
    await user.click(control("Show more entries"));
    await waitFor(() => expect(dialog().getAllByRole("listitem")[20]).toHaveFocus());
    expect(saved).not.toHaveBeenCalled();
  });
});
