import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkCheckpoint, Workspace } from "../../platform/client";
import { id, progressWorkspace } from "../../progress/__tests__/fixtures";
import { displayDay } from "../routines";
import WeeklyReviewDialog from "../WeeklyReviewDialog";
import { entry, monday, scheduled, today, weekly } from "./routineFixtures";

const button = (name: string) => screen.getByRole("button", { name });
const picker = () => screen.getByLabelText("Review week");
function open(workspace = progressWorkspace) {
  render(<WeeklyReviewDialog workspace={workspace} launcher={document.createElement("button")} onClose={vi.fn()} />);
  return userEvent.setup({ delay: null });
}

function checkpoint(sequence: number, day: string): WorkCheckpoint {
  const action = progressWorkspace.actions[0];
  return {
    id: id(500 + sequence), sequence, command_id: id(600 + sequence), objective_id: action.objective_id,
    action_id: action.id, action_revision: action.revision, description: action.description, stop_condition: action.stop_condition,
    note: "Recorded change " + sequence, recorded_at: new Date(day + "T12:00:00").toISOString(), reference: "Private reference",
    resumption_note: "Private note", provenance: "self_report", supersedes: null, correction_reason: null,
  };
}
const withHistory = (checkpoints: WorkCheckpoint[]): Workspace => ({
  ...progressWorkspace, daily: { ...progressWorkspace.daily, checkpoints },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 30, 10));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Weekly review", () => {
  it("jumps to an older week, steps through a gap and shows only the corrected account on the original date", async () => {
    const original = checkpoint(1, "2026-11-15");
    const latest = { ...checkpoint(2, today), supersedes: original.id, correction_reason: "Updated the note" };
    const user = open(withHistory([original, latest]));
    expect(screen.getByText("No checkpoints for this week.")).toBeVisible();
    await user.selectOptions(picker(), "2026-11-09");
    expect(button("Previous week")).toBeDisabled();
    expect(screen.getByText(latest.note)).toBeVisible();
    expect(screen.getByText(displayDay("2026-11-15"))).toBeVisible();
    expect(screen.getByText(/Corrected/)).toHaveTextContent(displayDay(today));
    expect(screen.queryByText(original.note)).toBeNull();
    expect(screen.queryByText(/Private/)).toBeNull();
    const cells = within(screen.getByRole("row", { name: /^Checkpoints / })).getAllByRole("cell");
    expect(cells.map(cell => cell.textContent)).toEqual(["0", "0", "0", "0", "0", "0", "1", "1"]);
    await user.click(button("Next week"));
    expect(picker()).toHaveValue("2026-11-16");
    expect(screen.getByText("No checkpoints for this week.")).toBeVisible();
    await user.click(button("This week"));
    expect(picker()).toHaveValue(monday);
    expect(button("Next week")).toBeDisabled();
  });

  it("shows carried dates, undone entries and the recorded weekly target without counting undone activity", async () => {
    const older = entry(scheduled, { period_start: "2026-12-25", recorded_on: monday });
    const changed = { ...weekly, schedule: { kind: "weekly" as const, target: 5 } };
    const user = open({ ...progressWorkspace, routines: { definitions: [scheduled, changed], occurrences: [
      older, entry(weekly, { id: id(302) }), entry(weekly, { id: id(303), slot: 2, status: "open" }),
    ] } });
    await user.click(button("Routine activity"));
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "2");
    expect(screen.getByText("1 of 2")).toBeVisible();
    const counts = within(screen.getByRole("row", { name: /^Routines done / })).getAllByRole("cell");
    expect(counts.map(cell => cell.textContent)).toEqual(["1", "0", "1", "–", "–", "–", "–", "2"]);
    await user.click(button("Show entries for " + scheduled.title));
    expect(screen.getByText(/Scheduled for/)).toHaveTextContent(displayDay(older.period_start));
    await user.click(button("Show entries for " + weekly.title));
    expect(screen.getByText(/Undone/)).toBeVisible();
    await user.click(button("Previous week"));
    expect(screen.getByText("No routine activity for this week.")).toBeVisible();
  });

  it("keeps keyboard focus on the first added checkpoint when the last page removes the button", async () => {
    const user = open(withHistory(Array.from({ length: 12 }, (_, index) => checkpoint(index + 1, today))));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    button("Show 10 more").focus();
    await user.keyboard("{Enter}");
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(screen.getAllByRole("listitem")[10]).toHaveFocus();
    await user.tab();
    expect(button("Close review")).toHaveFocus();
    await user.click(button("Previous week"));
    await user.click(button("This week"));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
  });

  it("keeps priorities explicitly current in past weeks and distinguishes a blocked action", async () => {
    const action = progressWorkspace.actions[0];
    const user = open({ ...progressWorkspace, flow: { references: [], steps: [
      { ...action, id: id(401), current_action_id: action.id, status: "blocked", position: null,
        blocked_reason: "Awaiting supplies", description: null, stop_condition: null },
    ] } });
    await user.click(button("Previous week"));
    await user.click(button("Current priorities"));
    expect(screen.getByText(/today’s priority order/)).toBeVisible();
    expect(screen.getByText("In focus")).toBeVisible();
    expect(screen.getByText("Blocked action").parentElement).toHaveTextContent(action.description);
    expect(screen.queryByText("Awaiting supplies")).toBeNull();
  });

  it("rechecks local checkpoint dates on a time zone change even when today stays the same", () => {
    const item = checkpoint(1, monday);
    item.recorded_at = new Date(2026, 11, 28, 0, 30).toISOString();
    const workspace = withHistory([item]);
    workspace.routines = { definitions: [scheduled], occurrences: [entry(scheduled, { recorded_on: monday, period_start: monday })] };
    open(workspace);
    expect(screen.getByText(item.note)).toBeVisible();

    // Simulate a move west across midnight for this timestamp only. Leave the
    // host system's time zone and this Wednesday's date unchanged.
    const originalDay = Date.prototype.getDate;
    const options = new Intl.DateTimeFormat().resolvedOptions();
    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...options, timeZone: options.timeZone === "UTC" ? "America/Los_Angeles" : "UTC",
    });
    const date = vi.spyOn(Date.prototype, "getDate").mockImplementation(function (this: Date) {
      return this.valueOf() === Date.parse(item.recorded_at) ? 27 : originalDay.call(this);
    });
    try {
      fireEvent.focus(window);
      expect(picker()).toHaveValue(monday);
      expect(screen.queryByText(item.note)).toBeNull();
      expect(within(screen.getByRole("row", { name: /^Routines done / })).getAllByRole("cell")[0]).toHaveTextContent("1");
      fireEvent.click(button("Previous week"));
      expect(screen.getByText(item.note)).toBeVisible();
    } finally {
      date.mockRestore();
      zone.mockRestore();
    }
  });

  it("follows the current week through Monday but preserves a historical selection on resume", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(2027, 0, 3, 23, 59, 59));
    open(withHistory([checkpoint(1, today)]));
    expect(picker()).toHaveValue(monday);
    await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    expect(picker()).toHaveValue("2027-01-04");
    expect(screen.getByText("No checkpoints for this week.")).toBeVisible();
    fireEvent.click(button("Previous week"));
    vi.setSystemTime(new Date(2027, 0, 12));
    fireEvent.focus(window);
    expect(picker()).toHaveValue(monday);
    expect(screen.getByText("Recorded change 1")).toBeVisible();
    fireEvent.click(button("This week"));
    expect(picker()).toHaveValue("2027-01-11");
  });
});
