import type { RoutineOccurrence, WorkCheckpoint, Workspace } from "../platform/client";
import { organizedObjectives } from "./ObjectiveManager";
import { currentRoutine, localDay, shiftDay, weekStart } from "./routines";

function newestEntry(a: RoutineOccurrence, b: RoutineOccurrence) {
  return b.recorded_on.localeCompare(a.recorded_on) || b.updated_at.localeCompare(a.updated_at)
    || b.slot - a.slot || b.id.localeCompare(a.id);
}

// The selected week starts on a local Monday. Its history and the current
// priority list are projections of the same committed workspace.
export function weeklyReview(workspace: Workspace, start: string, today: string) {
  const thisWeek = weekStart(today);
  const recordedWeeks = new Set([thisWeek, shiftDay(thisWeek, -7)]);
  const days = Array.from({ length: 7 }, (_, i) => ({ date: shiftDay(start, i), checkpoints: 0, done: 0 }));
  const byDay = new Map(days.map(day => [day.date, day]));
  const projects = new Map(workspace.projects.map(project => [project.id, project]));
  const objectives = new Map(workspace.objectives.map(objective => [objective.id, objective]));

  // Rust validates that each checkpoint has at most one successor and that
  // corrections cannot cycle. Follow the chain even across week boundaries.
  const corrections = new Map<string, WorkCheckpoint>();
  for (const row of workspace.daily.checkpoints) {
    if (row.supersedes) corrections.set(row.supersedes, row);
  }
  const checkpoints = workspace.daily.checkpoints.flatMap(original => {
    if (original.supersedes) return [];
    const date = localDay(new Date(original.recorded_at));
    if (date > today) return [];
    recordedWeeks.add(weekStart(date));
    const day = byDay.get(date);
    if (!day) return [];
    let checkpoint = original;
    // A clock adjustment can put a later correction before its predecessor.
    let next = corrections.get(original.id);
    while (next) {
      if (localDay(new Date(next.recorded_at)) <= today) checkpoint = next;
      next = corrections.get(next.id);
    }
    day.checkpoints++;
    const objective = objectives.get(original.objective_id)!;
    return [{ original, checkpoint, date, objective, project: projects.get(objective.project_id)! }];
  }).sort((a, b) => b.original.recorded_at.localeCompare(a.original.recorded_at)
    || b.original.sequence - a.original.sequence);

  const history = new Map<string, RoutineOccurrence[]>();
  for (const row of workspace.routines.occurrences) {
    if (row.recorded_on <= today) recordedWeeks.add(weekStart(row.recorded_on));
    const rows = history.get(row.routine_id);
    if (rows) rows.push(row);
    else history.set(row.routine_id, [row]);
  }
  const routines = workspace.routines.definitions.flatMap(routine => {
    const rows = history.get(routine.id) ?? [];
    // A carried entry belongs to the day it was resolved. Its original
    // scheduled day stays available in the occurrence for display.
    const entries = rows.filter(row => row.recorded_on <= today && byDay.has(row.recorded_on)).sort(newestEntry);
    if (!entries.length && (start !== thisWeek || currentRoutine(routine, rows, today).kind !== "weekly")) return [];
    // Every weekly slot has the same frozen target, including undone slots.
    const schedule = entries[0]?.schedule ?? routine.schedule;
    const counts = { done: 0, skipped: 0, open: 0 };
    for (const entry of entries) {
      counts[entry.status]++;
      if (entry.status === "done") byDay.get(entry.recorded_on)!.done++;
    }
    return [{
      routine, title: entries[0]?.title ?? routine.title, entries, ...counts,
      target: schedule.kind === "weekly" ? schedule.target : null,
    }];
  }).sort((a, b) => a.title.localeCompare(b.title) || a.routine.id.localeCompare(b.routine.id));

  const actions = new Map(workspace.actions.map(action => [action.objective_id, action]));
  const steps = new Map(workspace.flow.steps.filter(step => step.current_action_id !== null)
    .map(step => [step.current_action_id, step]));
  const priorities = organizedObjectives(workspace).filter(row => row.organization.status === "active")
    .map(({ objective }) => {
      const action = actions.get(objective.id);
      return { objective, project: projects.get(objective.project_id)!, action, step: action && steps.get(action.id) };
    });

  const weeks = [...recordedWeeks].sort().reverse();
  return { checkpoints, routines, priorities, days, weeks, earliest: weeks[weeks.length - 1] };
}
