import { describe, expect, it } from "vitest";
import type { Routine, RoutineOccurrence, WorkCheckpoint, Workspace } from "../../platform/client";
import { id, progressWorkspace, timestamp } from "../../progress/__tests__/fixtures";
import { weeklyReview } from "../weeklyReview";
import { entry, monday, scheduled, today, weekly } from "./routineFixtures";

function checkpoint(sequence: number, at: Date, previous?: WorkCheckpoint): WorkCheckpoint {
  const action = progressWorkspace.actions[0];
  return {
    id: id(400 + sequence), sequence, command_id: id(500 + sequence), objective_id: action.objective_id,
    note: "Observation " + sequence, reference: null, provenance: "self_report", recorded_at: at.toISOString(),
    description: action.description, stop_condition: action.stop_condition, resumption_note: null,
    action_id: action.id, action_revision: action.revision, supersedes: previous?.id ?? null,
    correction_reason: previous ? "Updated wording" : null,
  };
}

function state(checkpoints: WorkCheckpoint[] = [], definitions: Routine[] = [], occurrences: RoutineOccurrence[] = []): Workspace {
  return {
    ...progressWorkspace, daily: { ...progressWorkspace.daily, checkpoints },
    routines: { definitions, occurrences },
  };
}

describe("weekly review", () => {
  it("keeps an empty current and preceding week available without creating activity", () => {
    const workspace = { ...state(), selected_objective_id: null, objectives: [], actions: [], projects: [] };
    const review = weeklyReview(workspace, monday, today);
    expect(review).toMatchObject({ weeks: [monday, "2026-12-21"], earliest: "2026-12-21",
      checkpoints: [], routines: [], priorities: [] });
    expect(review.days.map(day => day.date)).toEqual([
      monday, "2026-12-29", today, "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(review.days.every(day => day.checkpoints === 0 && day.done === 0)).toBe(true);
  });

  it("uses local midnight boundaries and the original date when a correction crosses a week", () => {
    const before = checkpoint(1, new Date(2026, 11, 27, 23, 59, 59, 999));
    const first = checkpoint(2, new Date(2026, 11, 28));
    const last = checkpoint(3, new Date(2027, 0, 3, 23, 59, 59, 999));
    const correction = checkpoint(4, new Date(2027, 0, 4), first);
    const latest = checkpoint(5, new Date(2027, 0, 5), correction);
    const workspace = state([latest, first, before, correction, last]);
    workspace.daily.objectives = [{ ...progressWorkspace.daily.objectives[0], status: "archived" }];
    const review = weeklyReview(workspace, monday, "2027-01-05");
    expect(review.priorities).toEqual([]);
    expect(review.checkpoints.map(row => row.checkpoint)).toEqual([last, latest]);
    expect(review.checkpoints[1]).toMatchObject({ date: monday, original: first,
      objective: workspace.objectives[0], project: workspace.projects[0] });
    expect(review.days.map(day => day.checkpoints)).toEqual([1, 0, 0, 0, 0, 0, 1]);
    expect(weeklyReview(workspace, "2027-01-04", "2027-01-05").checkpoints).toEqual([]);
    expect(weeklyReview(workspace, monday, "2027-01-04").checkpoints[1].checkpoint).toEqual(correction);
  });

  it("finds the latest applicable correction after the device clock moves back", () => {
    const original = checkpoint(1, new Date(2026, 11, 28));
    const ahead = checkpoint(2, new Date(2027, 0, 4), original);
    const corrected = checkpoint(3, new Date(2026, 11, 29), ahead);
    const workspace = state([original, ahead, corrected]);
    const review = weeklyReview(workspace, monday, today);
    expect(review.checkpoints.map(row => row.checkpoint.id)).toEqual([corrected.id]);
    expect(review.days.map(day => day.checkpoints)).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect(weeklyReview(workspace, monday, monday).checkpoints[0].checkpoint).toEqual(original);
  });

  it("indexes only distinct recorded weeks and excludes future entries and corrections", () => {
    const old = checkpoint(1, new Date(2024, 1, 29, 9));
    const next = checkpoint(2, new Date(2026, 11, 31));
    const future = checkpoint(3, new Date(2027, 0, 4), old);
    const workspace = state([old, next, future], [weekly], [
      entry(weekly, { recorded_on: "2026-12-18", period_start: "2026-12-14" }),
      entry(weekly, { id: id(302), slot: 2, recorded_on: "2026-12-20", period_start: "2026-12-14" }),
      entry(weekly, { id: id(303), recorded_on: "2027-01-04", period_start: "2027-01-04" }),
    ]);
    const review = weeklyReview(workspace, monday, today);
    expect(review.weeks).toEqual([monday, "2026-12-21", "2026-12-14", "2024-02-26"]);
    expect(review.earliest).toBe("2024-02-26");
    expect(review.checkpoints).toHaveLength(0);
    expect(review.routines).toHaveLength(0);
    expect(weeklyReview(workspace, review.earliest, today).checkpoints[0].checkpoint).toEqual(old);
  });

  it("preserves a historical target and saved names through undo, rename, pause and a later target edit", () => {
    const paused: Routine = { ...weekly, paused: true, title: "Revised", schedule: { kind: "weekly", target: 7 } };
    const one = entry(weekly, { recorded_on: monday });
    const two = entry(weekly, { id: id(302), slot: 2, status: "open", title: "Later title" });
    const review = weeklyReview(state([], [paused], [one, two]), monday, "2027-01-05");
    expect(review.routines).toEqual([{
      routine: paused, title: two.title, target: 2, done: 1, skipped: 0, open: 1, entries: [two, one],
    }]);
    expect(review.days.map(day => day.done)).toEqual([1, 0, 0, 0, 0, 0, 0]);
  });

  it("counts same-day slots, keeps a fully undone target and starts a new week with the latest target", () => {
    const edited: Routine = { ...weekly, schedule: { kind: "weekly", target: 4 } };
    const one = entry(weekly);
    const two = entry(weekly, { slot: 2, id: id(302) });
    const current = weeklyReview(state([], [edited], [one, two]), monday, today);
    expect(current.routines[0]).toMatchObject({ done: 2, target: 2, entries: [two, one] });
    expect(current.days[2].done).toBe(2);
    const undone = state([], [edited], [{ ...one, status: "open" }]);
    expect(weeklyReview(undone, monday, today).routines[0]).toMatchObject({ done: 0, target: 2, open: 1 });
    expect(weeklyReview(undone, "2027-01-04", "2027-01-04").routines[0])
      .toMatchObject({ done: 0, target: 4, open: 0, entries: [] });
  });

  it("counts a carried occurrence on its recorded local date and separates skipped and reopened entries", () => {
    const carried: Routine = { ...scheduled, schedule: { kind: "scheduled", keep_open: true, weekdays: [1, 2, 3, 5] } };
    const late = entry(carried, { period_start: "2026-12-18", recorded_on: monday });
    const skipped = entry(carried, { id: id(302), period_start: "2026-12-29", recorded_on: "2026-12-29", status: "skipped" });
    const reopened = entry(carried, { id: id(303), status: "open" });
    const workspace = state([], [carried], [skipped, late, reopened]);
    const review = weeklyReview(workspace, monday, today);
    expect(review.routines[0]).toMatchObject({ done: 1, skipped: 1, open: 1, target: null, entries: [reopened, skipped, late] });
    expect(review.days.map(day => day.done)).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect(review.weeks).toEqual([monday, "2026-12-21"]);
    expect(weeklyReview(workspace, "2026-12-14", today).routines).toEqual([]);
  });

  it("shows zero only for an active weekly target already available this week", () => {
    const workspace = state([], [scheduled, weekly, { ...weekly, id: id(203), paused: true },
      { ...weekly, id: id(204), starts_on: "2026-12-31" }]);
    expect(weeklyReview(workspace, monday, today).routines).toMatchObject([{ routine: weekly, done: 0, target: 2 }]);
    expect(weeklyReview(workspace, "2026-12-21", today).routines).toEqual([]);
  });

  it("retains current priority order and current step identity when browsing history without changing any records", () => {
    const workspace = structuredClone(progressWorkspace);
    const [focused, other, paused] = [workspace.objectives[0], { ...workspace.objectives[0], id: id(102), title: "Seeds" },
      { ...workspace.objectives[0], id: id(103), title: "Pots" }];
    workspace.objectives = [focused, other, paused];
    workspace.daily.objectives = [other, focused, paused].map((objective, priority) => ({
      objective_id: objective.id, priority, status: priority === 2 ? "paused" : "active", revision: 1, updated_at: timestamp,
    }));
    const metadata = { objective_id: focused.id, created_at: timestamp, updated_at: timestamp, revision: 1 };
    workspace.flow.steps = [
      { ...metadata, id: id(105), status: "ready", current_action_id: null, position: 0,
        description: "Queue entry", stop_condition: "Visible", blocked_reason: null },
      { ...metadata, id: id(106), status: "blocked", current_action_id: workspace.actions[0].id, position: null,
        description: null, stop_condition: null, blocked_reason: "Waiting for seeds" },
    ];
    const before = structuredClone(workspace);
    const review = weeklyReview(workspace, "2026-12-21", today);
    const project = workspace.projects[0];
    expect(review.priorities).toEqual([
      { objective: other, project, action: undefined, step: undefined },
      { objective: focused, project, action: workspace.actions[0], step: workspace.flow.steps[1] },
    ]);
    expect(workspace).toEqual(before);
  });
});
