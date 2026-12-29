import { describe, expect, it } from "vitest";
import type { Routine } from "../../platform/client";
import { currentRoutine, localDay, shiftDay, weekStart } from "../routines";
import { entry, monday, scheduled, today, weekly } from "./routineFixtures";

describe("local routine calendar", () => {
  it("uses local dates and whole calendar days through leap days, time changes and New Year", () => {
    expect(localDay(new Date(2026, 0, 1, 0, 1))).toBe("2026-01-01");
    expect(localDay(new Date(2026, 0, 1, 23, 59))).toBe("2026-01-01");
    expect(shiftDay("2024-02-28", 1)).toBe("2024-02-29");
    expect(shiftDay("2026-03-07", 2)).toBe("2026-03-09");
    expect(shiftDay("2026-10-31", 2)).toBe("2026-11-02");
    expect(weekStart("2027-01-03")).toBe(monday);
    expect(weekStart("2027-01-04")).toBe("2027-01-04");
  });

  it("offers only today's item or the next scheduled day without materializing missed days", () => {
    expect(currentRoutine(scheduled, [], today)).toEqual({ kind: "scheduled", status: "open", start: today });
    expect(currentRoutine(scheduled, [], "2026-12-31")).toEqual({ kind: "upcoming", date: "2027-01-01" });
    expect(currentRoutine({ ...scheduled, paused: true }, [], today)).toEqual({ kind: "paused" });
    expect(currentRoutine({ ...scheduled, starts_on: "2027-01-01" }, [], today)).toEqual({ kind: "upcoming", date: "2027-01-01" });
    expect(currentRoutine(weekly, [entry(weekly)], monday)).toEqual({ kind: "future" });
  });

  it("keeps one item from the first eligible date and resolves through the recorded date", () => {
    const held: Routine = { ...scheduled, schedule: { kind: "scheduled", weekdays: [1, 5], keep_open: true } };
    const missed = entry(held, { period_start: "2026-12-18", recorded_on: "2026-12-26" });
    const resolved = entry(held, { period_start: monday, status: "skipped" });
    expect(currentRoutine(held, [], today)).toEqual({ kind: "scheduled", status: "open", start: "2026-12-18" });
    expect(currentRoutine(held, [missed], today)).toEqual({ kind: "scheduled", status: "open", start: monday });
    expect(currentRoutine(held, [resolved, missed], today)).toEqual({ kind: "scheduled", status: "skipped", start: monday });
    expect(currentRoutine(held, [missed, { ...resolved, status: "open" }], today)).toEqual({ kind: "scheduled", status: "open", start: monday });
    expect(currentRoutine(held, [missed, resolved], "2026-12-31")).toEqual({ kind: "upcoming", date: "2027-01-01" });
  });

  it("fixes a weekly target after the first log, even after undo, and resets on Monday", () => {
    const edited: Routine = { ...weekly, schedule: { kind: "weekly", target: 4 } };
    const undone = entry(weekly, { status: "open" });
    expect(currentRoutine(edited, [undone], today)).toEqual({ kind: "weekly", start: monday, count: 0, target: 2 });
    const entries = [entry(weekly), entry(weekly, { slot: 2 })];
    expect(currentRoutine(edited, entries, "2027-01-03")).toEqual({ kind: "weekly", start: monday, count: 2, target: 2 });
    expect(currentRoutine(edited, entries, "2027-01-04")).toEqual({ kind: "weekly", start: "2027-01-04", count: 0, target: 4 });
  });
});
