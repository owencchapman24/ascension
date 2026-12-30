import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Modal from "../Modal";
import type { Workspace } from "../platform/client";
import { dayNames, displayDay, localDay, shiftDay, weekStart } from "./routines";
import { useToday } from "./useToday";
import { weeklyReview } from "./weeklyReview";
import "./WeeklyReviewDialog.css";

type Review = ReturnType<typeof weeklyReview>;
const sections = {
  checkpoints: "Checkpoints",
  routines: "Routine activity",
  priorities: "Current priorities",
};
type Section = keyof typeof sections;
const pageSize = 10;

function Activity({ days, today }: { days: Review["days"]; today: string }) {
  return <table className="week-activity" aria-label="Activity by local date">
    <thead><tr>
      <th scope="col">Activity</th>
      {days.map(({ date }, index) => <th key={date} scope="col" aria-current={date === today ? "date" : undefined}>
        <time dateTime={date} title={displayDay(date)}>
          <span>{dayNames[index].slice(0, 3)}</span>{Number(date.slice(-2))}
        </time>
      </th>)}
      <th scope="col">Total</th>
    </tr></thead>
    <tbody>
      {(["checkpoints", "done"] as const).map(field => <tr key={field}>
        <th scope="row">{field === "checkpoints" ? "Checkpoints" : "Routines done"}</th>
        {days.map(day => <td key={day.date} className={day[field] ? "recorded" : ""}>
          {day.date > today ? <span aria-label="Upcoming">–</span> : day[field]}
        </td>)}
        <td>{days.reduce((sum, day) => sum + day[field], 0)}</td>
      </tr>)}
    </tbody>
  </table>;
}

function RoutineRow({ row }: { row: Review["routines"][number] }) {
  const [expanded, setExpanded] = useState(false);
  const { title, routine, target, done, open, skipped, entries } = row;
  const detailId = "week-entries-" + routine.id;
  return <li data-routine-id={routine.id} tabIndex={-1}>
    <div className="week-line">
      <strong>{title}</strong>
      <span className="week-count">{target === null ? done + " done" : done + " of " + target}</span>
    </div>
    {target !== null && <progress value={done} max={target} aria-label={title + " weekly target"} />}
    <div className="week-line">
      <span className="muted">
        {target === null ? skipped + " skipped · " + open + " reopened" : "Weekly target" + (open ? " · " + open + " undone" : "")}
        {routine.paused && " · Paused now"}
      </span>
      {entries.length > 0 && <button type="button" className="text-button small" aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined} aria-label={(expanded ? "Hide entries for " : "Show entries for ") + title}
        onClick={() => setExpanded(!expanded)}>{expanded ? "Hide entries" : "Show entries"}</button>}
    </div>
    {expanded && <ul id={detailId} className="week-entries">{entries.map(entry => <li key={entry.id}>
      <time dateTime={entry.recorded_on}>{displayDay(entry.recorded_on)}</time>
      {" · "}{entry.status === "done" ? "Done" : entry.status === "skipped" ? "Skipped" : target ? "Undone" : "Reopened"}
      {entry.schedule.kind === "scheduled" && entry.period_start !== entry.recorded_on && " · Scheduled for " + displayDay(entry.period_start)}
      {entry.title !== title && " · " + entry.title}
    </li>)}</ul>}
  </li>;
}

function ReviewList({ section, review, focus }: { section: Section; review: Review; focus: string | null }) {
  const [limit, setLimit] = useState(pageSize);
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (limit > pageSize) list.current?.querySelectorAll<HTMLElement>(":scope > li")[limit - pageSize]?.focus();
  }, [limit]);
  const count = review[section].length;
  const hint = {
    checkpoints: "Saved accounts, newest first. Corrections appear on the original day.",
    routines: "Entries use the day you logged them. Weekly targets keep the value set by the first entry.",
    priorities: "Active objectives in today’s priority order, even when viewing a past week.",
  };
  const empty = {
    checkpoints: "No checkpoints for this week.",
    routines: "No routine activity for this week.",
    priorities: "No active objectives.",
  };
  return <section aria-label={sections[section]}>
    <p className="muted week-hint">{hint[section]}</p>
    {!count && <p className="week-empty">{empty[section]}</p>}
    <ol className="week-list" ref={list}>
      {section === "checkpoints" && review.checkpoints.slice(0, limit).map(({ checkpoint, original, date, objective, project }) =>
        <li key={original.id} data-checkpoint-id={checkpoint.id} tabIndex={-1}>
          <div className="week-line">
            <strong>{objective.title}</strong>
            <time dateTime={date}>{displayDay(date)}</time>
          </div>
          <p className="muted">{project.title}{checkpoint.supersedes && " · Corrected " + displayDay(localDay(new Date(checkpoint.recorded_at)))}</p>
          <p className="preserve-text">{checkpoint.note}</p>
        </li>)}
      {section === "routines" && review.routines.slice(0, limit).map(row => <RoutineRow row={row} key={row.routine.id} />)}
      {section === "priorities" && review.priorities.slice(0, limit).map(({ objective, project, action, step }, index) =>
        <li key={objective.id} data-objective-id={objective.id} tabIndex={-1}>
          <div className="week-line">
            <strong>{index + 1}. {objective.title}</strong>
            {objective.id === focus && <span className="week-count">In focus</span>}
          </div>
          <p className="muted">{project.title}</p>
          <p className="preserve-text">{action ? <>
            <b>{step?.status === "done" ? "Action marked done" : step?.status === "blocked" ? "Blocked action" : "Next action"}</b>
            {" · "}{action.description}
          </> : "No next action saved."}</p>
        </li>)}
    </ol>
    {count > limit && <button type="button" className="secondary small"
      onClick={() => setLimit(limit + pageSize)}>Show 10 more</button>}
  </section>;
}

export default function WeeklyReviewDialog({ workspace, launcher, onClose }: {
  workspace: Workspace; launcher: HTMLElement; onClose: () => void;
}) {
  const { today, timeZone } = useToday();
  const current = weekStart(today);
  const [selected, setSelected] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("checkpoints");
  const start = selected && selected < current ? selected : current;
  // Changing zones can move a checkpoint to an adjacent week without changing today.
  const review = useMemo(() => weeklyReview(workspace, start, today), [workspace, start, today, timeZone]);
  const picker = useRef<HTMLSelectElement>(null);
  const range = (date: string) => displayDay(date) + " – " + displayDay(shiftDay(date, 6));
  // Include an empty week reached by stepping between weeks with records.
  const choices = review.weeks.includes(start) ? review.weeks : [...review.weeks, start].sort().reverse();
  function show(week: string) {
    setSelected(week === current ? null : week);
    if (week === current || week === review.earliest) picker.current?.focus();
  }

  return <Modal title="Weekly review" launcher={launcher} onCancel={onClose}>
    <div className="weekly-review" data-week-start={start}>
      <div className="week-line week-header">
        <span className="muted">Read-only · Saved records on this device</span>
        <button type="button" className="text-button small" data-initial-focus onClick={onClose}>Close review</button>
      </div>
      <div className="week-picker">
        <button type="button" className="secondary small" disabled={start <= review.earliest}
          onClick={() => show(shiftDay(start, -7))}>Previous week</button>
        <select aria-label="Review week" ref={picker} value={start} onChange={event => show(event.target.value)}>
          {choices.map(date => <option key={date} value={date}>{range(date)}</option>)}
        </select>
        <button type="button" className="secondary small" disabled={start === current}
          onClick={() => show(shiftDay(start, 7))}>Next week</button>
        <button type="button" className="secondary small" disabled={start === current}
          onClick={() => show(current)}>This week</button>
      </div>
      <Activity days={review.days} today={today} />
      <div className="week-sections" role="group" aria-label="Review sections">
        {(Object.keys(sections) as Section[]).map(key => <button type="button" key={key}
          aria-pressed={section === key} onClick={() => setSection(key)}>{sections[key]}</button>)}
      </div>
      <p className="visually-hidden" role="status">{range(start)} · {sections[section]} · {review[section].length} listed</p>
      <ReviewList key={section + start} section={section} review={review} focus={workspace.selected_objective_id} />
    </div>
  </Modal>;
}
