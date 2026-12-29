import type { Routine, RoutineOccurrence, RoutineSchedule } from "../platform/client";

export const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// A period is a calendar date on this device. After reading today's local
// fields, do all calendar math without offsets or daylight-saving transitions.
export function localDay(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

const day = (date: string) => new Date(date + "T00:00:00Z");
const weekday = (date: string) => day(date).getUTCDay() || 7;
const dateLabel = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
export const displayDay = (date: string) => dateLabel.format(day(date));

export function shiftDay(date: string, days: number) {
  const d = day(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const weekStart = (date: string) => shiftDay(date, 1 - weekday(date));

export function scheduleLabel(schedule: RoutineSchedule) {
  if (schedule.kind === "weekly") return schedule.target + " per week";
  if (schedule.weekdays.length === 7) return "Every day";
  return schedule.weekdays.map((n) => dayNames[n - 1].slice(0, 3)).join(", ");
}

type Current =
  | { kind: "paused" }
  | { kind: "future" }
  | { kind: "upcoming"; date: string }
  | { kind: "scheduled"; start: string; status: RoutineOccurrence["status"] }
  | { kind: "weekly"; start: string; count: number; target: number };

// Rust rechecks the expected local date, period and slot on every write.
// Only explicitly recorded occurrences appear in the saved history.
export function currentRoutine(routine: Routine, history: RoutineOccurrence[], today: string): Current {
  if (routine.paused) return { kind: "paused" };
  if (history.some((record) => record.recorded_on > today)) return { kind: "future" };
  if (routine.starts_on > today) return { kind: "upcoming", date: routine.starts_on };
  const schedule = routine.schedule;
  if (schedule.kind === "weekly") {
    const start = weekStart(today);
    const entries = history.filter((record) => record.period_start === start);
    const frozen = entries[0]?.schedule;
    const target = frozen?.kind === "weekly" ? frozen.target : schedule.target;
    return { kind: "weekly", start, count: entries.filter((record) => record.status === "done").length, target };
  }

  let from = schedule.keep_open ? routine.starts_on : today;
  for (const record of history) {
    if (record.status === "open" || record.recorded_on > today) continue;
    if (record.recorded_on === today) return { kind: "scheduled", start: record.period_start, status: record.status };
    if (record.recorded_on >= from) from = shiftDay(record.recorded_on, 1);
  }
  const first = weekday(from);
  const offset = Math.min(...schedule.weekdays.map((d) => (d - first + 7) % 7));
  const start = shiftDay(from, offset);
  return start > today ? { kind: "upcoming", date: start } : { kind: "scheduled", start, status: "open" };
}
