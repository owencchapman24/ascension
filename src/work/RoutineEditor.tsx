import { useEffect, useRef, useState, type FormEvent } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import type { RoutineProps } from "./RoutineDialog";
import { dayNames, weekStart } from "./routines";

interface Props extends RoutineProps {
  routine?: api.Routine;
  today: string;
  refreshDay: () => string;
  finish: (message: string, routineId?: string) => void;
}

function initial(routine?: api.Routine) {
  const schedule = routine?.schedule;
  return {
    title: routine?.title ?? "",
    kind: schedule?.kind ?? "scheduled",
    days: schedule?.kind === "scheduled" ? schedule.weekdays : [1, 2, 3, 4, 5, 6, 7],
    keep: schedule?.kind === "scheduled" && schedule.keep_open,
    target: schedule?.kind === "weekly" ? String(schedule.target) : "3",
  };
}

export default function RoutineEditor({ routine, launcher, workspace, busy, today, refreshDay, run, onWorkspace, finish }: Props) {
  const [baseline] = useState(() => initial(routine));
  const [fields, setFields] = useState(baseline);
  const [known] = useState(() => new Set(workspace.routines.definitions.map((row) => row.id)));
  const [generation, setGeneration] = useState(workspace.generation);
  const [date, setDate] = useState(today);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState("");
  const restoreFocus = useRef(false);
  const { title, days, kind, target, keep } = fields;
  const dirty = JSON.stringify(fields) !== JSON.stringify(baseline);
  const length = [...title].length;
  const { definitions, occurrences } = workspace.routines;
  const changed = routine && JSON.stringify(routine) !== JSON.stringify(definitions.find((row) => row.id === routine.id));
  const needsReview = stale || generation !== workspace.generation || today !== date;
  const duplicate = !routine && definitions.some((row) => !known.has(row.id) && row.title === title);
  const week = weekStart(today);
  const frozen = routine && kind === "weekly" && occurrences.find((row) => row.routine_id === routine.id && row.period_start === week);
  const changedDays = days.join() !== baseline.days.join() || keep !== baseline.keep;

  // A save or reload can disable or remove the button that held focus.
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    (document.getElementById("routine-refresh") ?? document.getElementById("routine-title"))?.focus();
  });

  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);

  function cancel() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else finish("", routine?.id);
  }

  function refresh() {
    void run(async () => {
      restoreFocus.current = true;
      const saved = await api.loadWorkspace();
      onWorkspace(saved);
      setGeneration(saved.generation); setDate(refreshDay()); setStale(false); setError("");
      setNotice("Saved routines refreshed. Review your changes before saving.");
    }, (failure) => setError(failure.message));
  }

  function update(values: Partial<typeof fields>) {
    setFields({ ...fields, ...values });
    setError(""); setNotice("");
  }

  function invalid(id: string, message: string) {
    document.getElementById(id)?.focus();
    setError(message);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || changed || needsReview || duplicate) return;
    if (!title.trim() || length > 120 || /[\0\uD800-\uDFFF]/u.test(title)) {
      return invalid("routine-title", "Enter a routine name of 1 to 120 characters without null or invalid characters.");
    }
    if (kind === "scheduled" && days.length === 0) return invalid("routine-day-1", "Choose at least one day.");
    if (kind === "weekly" && (!Number.isInteger(Number(target)) || Number(target) < 1 || Number(target) > 21)) {
      return invalid("routine-target", "Choose a whole number from 1 to 21.");
    }
    const schedule: api.RoutineSchedule = kind === "scheduled"
      ? { kind, weekdays: days, keep_open: keep } : { kind, target: Number(target) };
    const change: api.RoutineChange = routine ? { kind: "edit", routine_id: routine.id, title, schedule }
      : { kind: "create", title, schedule };
    setError(""); setNotice("");
    void run(async () => {
      const saved = await api.changeRoutine({ expected_generation: generation, expected_date: date, change });
      onWorkspace(saved);
      const existing = new Set(definitions.map((item) => item.id));
      const id = routine?.id ?? saved.routines.definitions.find((item) => !existing.has(item.id))?.id;
      finish("Routine saved.", id);
    }, (failure) => {
      restoreFocus.current = true;
      setError(failure.message);
      setStale(failure.code === "conflict" || failure.code === "connection_error");
    });
  }

  if (discard) return <Modal title="Keep your unsaved routine?" launcher={launcher} onCancel={() => setDiscard(false)}>
    <p>Closing the editor will discard your changes.</p>
    <div className="button-row">
      <button type="button" onClick={() => setDiscard(false)}>Keep editing</button>
      <button type="button" className="secondary" onClick={() => finish("", routine?.id)}>Discard draft</button>
    </div>
  </Modal>;

  return <Modal title={routine ? "Edit routine" : "Add routine"} launcher={launcher} onCancel={cancel}>
    <form className="routine-editor" onSubmit={submit} noValidate>
      <fieldset className="optional-controls" disabled={busy}>
        <legend className="visually-hidden">Routine details</legend>
        <div className="routine-heading">
          <label htmlFor="routine-title">Routine name</label>
          <span id="routine-length" className={length > 120 ? "over-limit" : "muted"}>{length} / 120</span>
        </div>
        <input id="routine-title" data-initial-focus required autoComplete="off" value={title} aria-describedby="routine-length"
          aria-invalid={length > 120} placeholder={kind === "weekly" ? "e.g. Sketch outdoors" : "e.g. Check the seedlings"}
          onChange={(event) => update({ title: event.target.value })} />
        {!routine && <fieldset className="optional-controls routine-options">
          <legend>When</legend>
          <div className="routine-modes">
            <label><input id="routine-scheduled" type="radio" name="kind" checked={kind === "scheduled"}
              onChange={() => update({ kind: "scheduled" })} />Scheduled days</label>
            <label><input id="routine-weekly" type="radio" name="kind" checked={kind === "weekly"}
              onChange={() => update({ kind: "weekly" })} />Weekly target</label>
          </div>
        </fieldset>}
        {kind === "scheduled" ? <fieldset className="optional-controls routine-options">
          <legend>Repeat on</legend>
          <div className="routine-days">
            {dayNames.map((name, i) => <label key={name}>
              <input type="checkbox" aria-label={name} id={"routine-day-" + (i + 1)} checked={days.includes(i + 1)}
                onChange={(event) => update({ days: event.target.checked
                  ? [...days, i + 1].sort((a, b) => a - b) : days.filter((n) => n !== i + 1) })} />
              <span>{name.slice(0, 3)}</span>
            </label>)}
          </div>
          <label className="check-label"><input type="checkbox" id="routine-keep-open" checked={keep}
            onChange={(event) => update({ keep: event.target.checked })} />Keep one unfinished item open</label>
          <p className="muted">{keep ? "An unfinished item stays visible until you mark it done or skip it. Missed dates never stack up."
            : "Each item is available on its scheduled day. Missed days pass quietly."}</p>
          {routine && changedDays && <p className="notice">The new schedule starts today. It replaces any unrecorded item and keeps your history.</p>}
        </fieldset> : <div className="routine-options">
          <label htmlFor="routine-target">Times per week</label>
          <input type="number" id="routine-target" min={1} max={21} step={1} required value={target}
            onChange={(event) => update({ target: event.target.value })} />
          <p className="muted">Choose 1 to 21. Log any day from Monday to Sunday, even several times in a day.</p>
          {frozen && frozen.schedule.kind === "weekly" && <p className="notice">This week’s target stays at {frozen.schedule.target}. A new target starts next Monday.</p>}
        </div>}
        {error && <p role="alert" className="field-error">{error}</p>}
        {changed ? <p role="alert" className="field-error">The saved routine changed. Copy any text you need, then cancel to review it.</p>
          : duplicate ? <p role="status" className="notice">A routine with this name was just saved. Cancel to review it before adding another.</p>
          : needsReview ? <p role="status" className="notice">Check the current day and saved routines before continuing. Your draft is kept.</p>
          : notice && <p role="status" className="notice">{notice}</p>}
        <div className="button-row">
          <button type="submit" disabled={changed || needsReview || duplicate}>Save routine</button>
          {needsReview && !changed && !duplicate && <button type="button" id="routine-refresh" className="secondary" onClick={refresh}>Refresh and keep draft</button>}
          <button type="button" className="secondary" onClick={cancel}>Cancel</button>
        </div>
      </fieldset>
    </form>
  </Modal>;
}
