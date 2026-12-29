import { useEffect, useRef, useState } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import { projectFlow } from "./flow";
import FlowEditor, { type Draft } from "./FlowEditor";
import "./FlowDialog.css";

export interface FlowProps {
  workspace: api.Workspace;
  objective: api.Objective;
  launcher: HTMLElement;
  busy: boolean;
  run: (task: () => Promise<void>, report: (error: api.CommandError) => void) => Promise<boolean>;
  onWorkspace: (workspace: api.Workspace) => void;
  onClose: () => void;
}

export function StepStatus({ step }: { step?: api.FlowStep }) {
  const status = step?.status ?? "ready";
  return <>
    <span className={"flow-status flow-" + status}>{status === "done" ? "Done" : status === "blocked" ? "Blocked" : "Ready"}</span>
    {step?.blocked_reason && <p className="flow-blocked-reason preserve-text">{step.blocked_reason}</p>}
  </>;
}

const pageSize = 20;

export default function FlowDialog(props: FlowProps) {
  const { workspace, objective, launcher, busy, run, onClose, onWorkspace } = props;
  const flow = projectFlow(workspace, objective.id);
  const { action, current, queue, references } = flow;
  const target = workspace.objectives.find((item) => item.id === objective.id);
  const available = !!target && workspace.selected_objective_id === objective.id;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<api.CommandError | null>(null);
  const [notice, setNotice] = useState("");
  const [stepLimit, setStepLimit] = useState(pageSize);
  const [refLimit, setRefLimit] = useState(pageSize);
  const focusAfter = useRef("");

  useEffect(() => {
    if (busy || draft) return;
    if (error) { document.getElementById("flow-reload")?.focus(); return; }
    if (!focusAfter.current) return;
    const id = focusAfter.current;
    focusAfter.current = "";
    // Let the modal restore focus first when returning from an editor.
    queueMicrotask(() => (document.getElementById(id) ?? document.querySelector<HTMLElement>(".flow-toolbar button"))?.focus());
  }, [busy, draft, error, workspace]);

  function begin(next: Draft) {
    setNotice(""); setError(null); setDraft(next);
  }
  function finish(message: string, focusId: string) {
    setNotice(message); setDraft(null); focusAfter.current = focusId;
  }
  function change(change: api.FlowChange, message: string, focusId: string) {
    setNotice(""); setError(null);
    void run(async () => {
      onWorkspace(await api.changeFlow({ expected_generation: workspace.generation, objective_id: objective.id, change }));
      finish(message, focusId);
    }, setError);
  }
  function reload() {
    void run(async () => {
      onWorkspace(await api.loadWorkspace());
      setError(null); finish("Project flow refreshed. Review your saved steps before trying again.", "flow-add-step");
    }, setError);
  }
  function move(step: api.QueuedStep, offset: -1 | 1) {
    const ids = queue.map((row) => row.id);
    const index = step.position, next = index + offset;
    if (next < 0 || next >= ids.length) return;
    [ids[index], ids[next]] = [ids[next], ids[index]];
    if (next >= stepLimit) setStepLimit(stepLimit + pageSize);
    change({ kind: "reorder", step_ids: ids }, "Queue order saved.", "flow-step-" + step.id);
  }
  function statusControls(step?: api.QueuedStep) {
    const status = (step ?? current)?.status ?? "ready";
    const step_id = step?.id ?? null;
    const rowId = step ? "flow-step-" + step.id : "flow-current";
    const set = (status: "ready" | "done") => change({ kind: "set_status", step_id, status, blocked_reason: null },
      status === "done" ? "Step marked done. The current action stays in place." : "Step ready.", rowId);
    return <>
      {status === "done" ? <button type="button" className="small secondary" onClick={() => set("ready")}>Reopen</button> : <>
        <button type="button" className="small secondary" onClick={() => set("done")}>Mark done</button>
        {status === "blocked" && <button type="button" className="small secondary" onClick={() => set("ready")}>Unblock</button>}
        <button type="button" className="small secondary" onClick={() => begin({ kind: "block", stepId: step_id })}>
          {status === "blocked" ? "Edit blocker" : "Block"}
        </button>
      </>}
    </>;
  }

  if (draft) return <FlowEditor {...props} draft={draft} onDone={finish} />;

  return <Modal title="Project flow" launcher={launcher} onCancel={() => { if (!busy) onClose(); }}>
    <p className="preserve-text">{target?.title ?? objective.title}</p>
    <div className="button-row flow-toolbar">
      <button type="button" id="flow-add-step" disabled={!available || busy || !!error} onClick={() => begin({ kind: "step" })}>Add step</button>
      <button type="button" id="flow-add-reference" className="secondary" disabled={!available || busy || !!error} onClick={() => begin({ kind: "reference" })}>Add reference</button>
      <button type="button" className="text-button" disabled={busy} onClick={onClose}>Close project flow</button>
    </div>
    {!available && <p role="alert" className="field-error">Your focus changed. Close project flow to review the saved workspace.</p>}
    {error && <div className="error-banner"><p role="alert">{error.message}</p>
      <button type="button" id="flow-reload" className="secondary" disabled={busy} onClick={reload}>Reload project flow</button></div>}
    {notice && <p role="status" className="notice">{notice}</p>}
    <fieldset className="optional-controls flow-content" disabled={busy || !available || !!error}>
      <legend className="visually-hidden">Steps and references</legend>
      <section className="flow-current" id="flow-current" tabIndex={-1} aria-label="Current action">
        <h3>Current action</h3>
        {action ? <>
          <StepStatus step={current} />
          <p className="preserve-text"><strong>{action.description}</strong></p>
          <p className="preserve-text muted">Stop when · {action.stop_condition}</p>
          <div className="button-row">{statusControls()}</div>
        </> : <p>Add a step and choose Make current, or save an action in Work.</p>}
      </section>
      <h3>Action queue · {queue.length}</h3>
      <p className="muted">Only you choose the current action. Marking a step done never accepts the objective or earns Build Credits.</p>
      {!queue.length && <p>No steps queued.</p>}
      <ol className="flow-queue" aria-label="Action queue">
        {queue.slice(0, stepLimit).map((step) => <li key={step.id} data-step-id={step.id} id={"flow-step-" + step.id} tabIndex={-1}>
          <StepStatus step={step} />
          <p className="preserve-text"><strong>{step.description}</strong></p>
          <p className="preserve-text muted">Stop when · {step.stop_condition}</p>
          <div className="button-row">
            {step.status === "ready" && <button type="button" className="small" onClick={() => begin({ kind: "switch", step })}>Make current</button>}
            <button type="button" className="small secondary" onClick={() => begin({ kind: "step", step })}>Edit step</button>
            {statusControls(step)}
            <button type="button" className="small secondary" disabled={step.position === 0} onClick={() => move(step, -1)}>Move up</button>
            <button type="button" className="small secondary" disabled={step.position === queue.length - 1} onClick={() => move(step, 1)}>Move down</button>
          </div>
        </li>)}
      </ol>
      {queue.length > stepLimit && <button type="button" className="secondary small" onClick={() => setStepLimit(stepLimit + pageSize)}>Show more steps</button>}
      <h3>References · {references.length}</h3>
      <p className="muted">These notes stay with the objective. Ascension saves the text without opening files or visiting links.</p>
      <ul className="flow-references" aria-label="References">
        {references.slice(0, refLimit).map((item) => <li key={item.id} data-reference-id={item.id} id={"flow-reference-" + item.id} tabIndex={-1}>
          <p className="preserve-text"><strong>{item.label}</strong></p>
          <p className="preserve-text">{item.location}</p>
          <div className="button-row">
            <button type="button" className="secondary small" onClick={() => begin({ kind: "reference", item })}>Edit reference</button>
            <button type="button" className="secondary small" onClick={() => begin({ kind: "remove", item })}>Remove reference</button>
          </div>
        </li>)}
      </ul>
      {references.length > refLimit && <button type="button" className="secondary small" onClick={() => setRefLimit(refLimit + pageSize)}>Show more references</button>}
    </fieldset>
  </Modal>;
}
