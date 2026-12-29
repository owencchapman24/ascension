import type { Routine, RoutineOccurrence } from "../../platform/client";
import { id, timestamp } from "../../progress/__tests__/fixtures";

export const today = "2026-12-30"; // Wednesday
export const monday = "2026-12-28";
export const scheduled: Routine = { id: id(201), revision: 1, created_at: timestamp, updated_at: timestamp,
  title: "Check seedlings", starts_on: "2026-12-18", paused: false,
  schedule: { kind: "scheduled", weekdays: [1, 3, 5], keep_open: false } };
export const weekly: Routine = { ...scheduled, id: id(202), schedule: { kind: "weekly", target: 2 }, title: "Sketch plants" };

export function entry(source: Routine, overrides: Partial<RoutineOccurrence> = {}): RoutineOccurrence {
  return { id: id(301), revision: 1, created_at: timestamp, updated_at: timestamp, title: source.title,
    schedule: source.schedule, routine_id: source.id, period_start: source.schedule.kind === "weekly" ? monday : today,
    status: "done", slot: 1, recorded_on: today, ...overrides };
}
