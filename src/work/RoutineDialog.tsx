import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import RoutineEditor from "./RoutineEditor";
import { currentRoutine, displayDay, localDay, scheduleLabel, shiftDay, weekStart } from "./routines";
import "./RoutineDialog.css";

export interface RoutineProps {
  workspace: api.Workspace;
  launcher: HTMLElement;
  busy: boolean;
  run: (task: () => Promise<void>, report: (failure: api.CommandError) => void) => Promise<boolean>;
  onWorkspace: (workspace: api.Workspace) => void;
  onClose: () => void;
}

const pageSize = 20;
const rowId = (id: string) => "routine-row-" + id;

function useToday() {
  const [today, setToday] = useState(() => localDay());
  const timer = useRef<number | undefined>(undefined);
  const refresh = useCallback(function refreshDay() {
    window.clearTimeout(timer.current);
    const now = new Date();
    const day = localDay(now);
    setToday(day);
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer.current = window.setTimeout(refreshDay, midnight.valueOf() - now.valueOf() + 50);
    return day;
  }, []);
  useEffect(() => {
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return { today, refreshDay: refresh };
}

function historyStatus(row: api.RoutineOccurrence) {
  if (row.status !== "open") return row.status === "done" ? "Done" : "Skipped";
  return row.schedule.kind === "weekly" ? "Undone" : "Reopened";
}

function historyDetail(row: api.RoutineOccurrence) {
  if (row.schedule.kind === "weekly") return "Week of " + displayDay(row.period_start) + " · " + row.slot + " of " + row.schedule.target;
  return scheduleLabel(row.schedule) + (row.period_start === row.recorded_on ? "" : " · Scheduled for " + displayDay(row.period_start));
}

export default function RoutineDialog(props: RoutineProps) {
  const { workspace, launcher, busy, run, onClose, onWorkspace } = props;
  const { definitions, occurrences } = workspace.routines;
  const { today, refreshDay } = useToday();
  const [editing, setEditing] = useState<{ routine?: api.Routine } | null>(null);
  const [history, setHistory] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const [error, setError] = useState<api.CommandError | null>(null);
  const [notice, setNotice] = useState("");
  const focusAfter = useRef("");
  const entries = useMemo(() => [...occurrences].sort((a, b) => b.recorded_on.localeCompare(a.recorded_on)
    || b.updated_at.localeCompare(a.updated_at) || b.slot - a.slot || b.id.localeCompare(a.id)), [occurrences]);
  const routines = useMemo(() => [...definitions].sort((a, b) => b.created_at.localeCompare(a.created_at)
    || a.id.localeCompare(b.id)), [definitions]);
  const byRoutine = useMemo(() => {
    const grouped = new Map<string, api.RoutineOccurrence[]>();
    for (const row of occurrences) {
      const records = grouped.get(row.routine_id);
      if (records) records.push(row);
      else grouped.set(row.routine_id, [row]);
    }
    return grouped;
  }, [occurrences]);

  useEffect(() => {
    if (busy || editing) return;
    const id = error ? "routine-reload" : focusAfter.current;
    focusAfter.current = "";
    if (id) queueMicrotask(() => (document.getElementById(id) ?? document.querySelector<HTMLElement>(".routine-toolbar button:enabled"))?.focus());
  }, [busy, editing, error, limit, workspace]);

  function finish(message: string, id?: string) {
    focusAfter.current = id ? rowId(id) : "routine-add";
    setNotice(message); setEditing(null);
  }

  function change(input: api.RoutineChange, message: string, id: string) {
    setNotice("");
    void run(async () => {
      const saved = await api.changeRoutine({ expected_generation: workspace.generation, expected_date: today, change: input });
      onWorkspace(saved);
      finish(message, id);
    }, setError);
  }

  function reload() {
    void run(async () => {
      onWorkspace(await api.loadWorkspace());
      refreshDay();
      setError(null);
      finish("Routines refreshed. Review your saved entries before trying again.");
    }, setError);
  }

  if (editing) return <RoutineEditor {...props} routine={editing.routine} today={today} refreshDay={refreshDay} finish={finish} />;
  const visible = history ? entries : routines;
  const week = weekStart(today);

  function item(routine: api.Routine) {
    const { id, schedule, paused } = routine;
    const view = currentRoutine(routine, byRoutine.get(id) ?? [], today);
    function record(start: string, slot: number, status: api.RoutineOccurrence["status"], message: string) {
      change({ kind: "record", routine_id: id, period_start: start, slot, status }, message, id);
    }
    const recurring = view.kind === "scheduled";
    const weekly = view.kind === "weekly";
    return <article key={id} className="routine-item" id={rowId(id)} data-routine-id={id} tabIndex={-1} aria-labelledby={"routine-name-" + id}>
      <div className="routine-heading">
        <h3 id={"routine-name-" + id} className="preserve-text">{routine.title}</h3>
        {paused && <span className="routine-tag paused">Paused</span>}
        {recurring && <span className="routine-tag">{view.status === "done" ? "Done" : view.status === "skipped"
          ? "Skipped" : view.start === today ? "Today" : "Open"}</span>}
        {weekly && <span className="routine-tag">{view.count} of {view.target} this week</span>}
      </div>
      {weekly ? <>
        <progress value={view.count} max={view.target} aria-label="Weekly progress" />
        <p className="muted">{displayDay(week)} – {displayDay(shiftDay(week, 6))}
          {schedule.kind === "weekly" && schedule.target !== view.target && " · Next week’s target is " + schedule.target}</p>
      </> : <p className="muted">{scheduleLabel(schedule)}
        {view.kind === "upcoming" && " · Next on " + displayDay(view.date)}
        {recurring && view.start !== today && " · Scheduled for " + displayDay(view.start)}
        {schedule.kind === "scheduled" && schedule.keep_open && " · Keeps one open"}</p>}
      {view.kind === "future" && <p>Check your device date. A later entry exists.</p>}
      <div className="button-row">
        {recurring && (view.status === "open" ? <>
          <button type="button" className="small" onClick={() => record(view.start, 1, "done", "Routine marked done.")}>Mark done</button>
          <button type="button" className="small secondary" onClick={() => record(view.start, 1, "skipped", "Routine skipped.")}>Skip</button>
        </> : <button type="button" className="small secondary" onClick={() => record(view.start, 1, "open", "Routine reopened.")}>Reopen</button>)}
        {weekly && view.count < view.target && <button type="button" className="small"
          onClick={() => record(view.start, view.count + 1, "done", "One activity logged.")}>Log one</button>}
        {weekly && view.count > 0 && <button type="button" className="small secondary"
          onClick={() => record(view.start, view.count, "open", "Last activity undone.")}>Undo last</button>}
        <button type="button" className="small text-button" onClick={() => setEditing({ routine })}>Edit</button>
        <button type="button" className="small text-button" onClick={() => change({ kind: "set_paused", routine_id: id, paused: !paused },
          paused ? "Routine resumed from today." : "Routine paused. Your history is saved.", id)}>{paused ? "Resume" : "Pause"}</button>
      </div>
    </article>;
  }

  return <Modal title="Routines" launcher={launcher} onCancel={() => { if (!busy) onClose(); }}>
    <div className="routine-panel">
      <div className="button-row routine-toolbar">
        {!history && <button type="button" id="routine-add" disabled={busy || !!error} onClick={() => setEditing({})}>Add routine</button>}
        <button type="button" className="secondary" disabled={busy} onClick={() => {
          setHistory(!history); setNotice(""); setLimit(pageSize);
        }}>{history ? "Current" : "History"}</button>
        <button type="button" className="text-button" disabled={busy} onClick={onClose}>Close routines</button>
      </div>
      {error && <div className="error-banner"><p role="alert">{error.message}</p>
        <button type="button" className="secondary" disabled={busy} id="routine-reload" onClick={reload}>Reload routines</button></div>}
      {notice && <p role="status" className="notice">{notice}</p>}
      {history ? <>
        <h3>History</h3>
        <p className="muted">Each entry shows its saved name, schedule and latest status.</p>
        {!entries.length && <p>No entries yet.</p>}
        <ol className="routine-history">
          {entries.slice(0, limit).map((entry) => <li key={entry.id} id={rowId(entry.id)} tabIndex={-1}>
            <div className="routine-heading">
              <strong className="preserve-text">{entry.title}</strong>
              <span className="routine-tag">{historyStatus(entry)}</span>
            </div>
            <p className="muted">{displayDay(entry.recorded_on)} · {historyDetail(entry)}</p>
          </li>)}
        </ol>
      </> : <>
        <p className="muted">Today · {displayDay(today)}. Routine entries don’t earn Build Credits.</p>
        {!routines.length && <div className="routine-empty">
          <h3>Choose your rhythm</h3>
          <p>Pick days for a recurring task, or set a weekly target and log it whenever it fits.</p>
        </div>}
        <fieldset className="optional-controls" disabled={busy || !!error}
          onClickCapture={(event) => { if (event.detail > 1) event.stopPropagation(); }}
          onKeyDown={(event) => { if (event.repeat && event.key === "Enter") event.preventDefault(); }}>
          <legend className="visually-hidden">Current routines</legend>
          {routines.slice(0, limit).map(item)}
        </fieldset>
      </>}
      {visible.length > limit && <button type="button" className="secondary small" disabled={busy} onClick={() => {
        focusAfter.current = rowId(visible[limit].id); setLimit(limit + pageSize);
      }}>Show more {history ? "entries" : "routines"}</button>}
    </div>
  </Modal>;
}
