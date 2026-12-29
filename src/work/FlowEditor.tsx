import { useEffect, useState, type FormEvent } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import { projectFlow, savedWorkVersion } from "./flow";
import type { FlowProps } from "./FlowDialog";

export type Draft =
  | { kind: "step"; step?: api.QueuedStep }
  | { kind: "block"; stepId: string | null }
  | { kind: "switch"; step: api.QueuedStep }
  | { kind: "reference"; item?: api.FlowReference }
  | { kind: "remove"; item: api.FlowReference };

interface Props extends FlowProps {
  draft: Draft;
  onDone: (message: string, focusId: string) => void;
}

function targetVersion(workspace: api.Workspace, id: string, draft: Draft) {
  const flow = projectFlow(workspace, id);
  const current = [flow.current, savedWorkVersion(workspace, id)];
  switch (draft.kind) {
    case "block": return draft.stepId === null ? current : flow.queue.find((item) => item.id === draft.stepId);
    case "switch": return [current, flow.queue.find((item) => item.id === draft.step.id)];
    case "step": return flow.queue.find((item) => item.id === draft.step?.id);
    case "remove":
    case "reference": return flow.references.find((item) => item.id === draft.item?.id);
  }
}

export default function FlowEditor({ draft, objective, launcher, workspace, busy, run, onWorkspace, onDone }: Props) {
  const id = objective.id;
  // Pin the draft to what the person saw. Focus and study refreshes can
  // deliver a new generation while the form stays open.
  const [source] = useState(() => projectFlow(workspace, id));
  const [original] = useState(() => JSON.stringify(targetVersion(workspace, id, draft)));
  const [generation, setGeneration] = useState(workspace.generation);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const blockTarget = draft.kind === "block" && draft.stepId ? source.queue.find((step) => step.id === draft.stepId) : source.current;
  const [baseline] = useState({
    description: draft.kind === "step" ? draft.step?.description ?? "" : "",
    stop: draft.kind === "step" ? draft.step?.stop_condition ?? "" : "",
    reason: draft.kind === "block" ? blockTarget?.blocked_reason ?? "" : "",
    label: draft.kind === "reference" ? draft.item?.label ?? "" : "",
    location: draft.kind === "reference" ? draft.item?.location ?? "" : "",
  });
  const [fields, setFields] = useState(baseline);
  const dirty = JSON.stringify(fields) !== JSON.stringify(baseline);
  const changed = workspace.selected_objective_id !== id || original !== JSON.stringify(targetVersion(workspace, id, draft));
  const needsReview = stale || generation !== workspace.generation;
  const title = draft.kind === "step" ? draft.step ? "Edit step" : "Add step"
    : draft.kind === "reference" ? draft.item ? "Edit reference" : "Add reference"
    : draft.kind === "block" ? "What is blocking this step?"
    : draft.kind === "remove" ? "Remove this reference?" : "Make this step current?";

  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);

  function cancel() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else onDone("", "");
  }
  function refresh() {
    void run(async () => {
      const next = await api.loadWorkspace();
      onWorkspace(next); setGeneration(next.generation); setStale(false); setError("");
      setNotice("Saved records refreshed. Review your draft before saving.");
    }, (failure) => setError(failure.message));
  }
  function save(change: api.FlowChange, message: string, focusId: string) {
    setError(""); setNotice("");
    void run(async () => {
      const next = await api.changeFlow({ expected_generation: generation, objective_id: id, change });
      onWorkspace(next); onDone(message, focusId);
    }, (failure) => {
      setError(failure.message);
      setStale(failure.code === "conflict" || failure.code === "connection_error");
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || needsReview || changed || duplicate) return;
    const form = event.currentTarget;
    for (const input of form.querySelectorAll<HTMLTextAreaElement>("textarea")) {
      const max = Number(input.dataset.limit);
      if (!input.value.trim() || input.value.includes("\0") || [...input.value].length > max) {
        setError(input.labels[0].textContent + " needs a nonempty value of at most " + max.toLocaleString() + " characters without null characters.");
        input.focus(); return;
      }
    }
    const { description, stop, label, location, reason } = fields;
    switch (draft.kind) {
      case "step":
        if (draft.step) save({ kind: "edit_step", step_id: draft.step.id, description, stop_condition: stop }, "Step saved.", "flow-step-" + draft.step.id);
        else save({ kind: "add_step", description, stop_condition: stop }, "Step added to the queue.", "flow-add-step");
        return;
      case "block":
        save({ kind: "set_status", step_id: draft.stepId, status: "blocked", blocked_reason: reason }, "Blocker saved.", draft.stepId ? "flow-step-" + draft.stepId : "flow-current");
        return;
      case "switch":
        save({ kind: "make_current", step_id: draft.step.id }, "Current action updated.", "flow-current");
        return;
      case "reference":
        if (draft.item) save({ kind: "edit_reference", reference_id: draft.item.id, label, location }, "Reference saved.", "flow-reference-" + draft.item.id);
        else save({ kind: "add_reference", label, location }, "Reference saved.", "flow-add-reference");
        return;
      case "remove":
        save({ kind: "remove_reference", reference_id: draft.item.id }, "Reference removed.", "flow-add-reference");
    }
  }
  function field(key: keyof typeof fields, label: string, limit: number, initial = true) {
    const length = [...fields[key]].length;
    const name = "flow-" + key;
    return <div className="field">
      <label htmlFor={name}>{label}</label>
      <textarea id={name} required rows={key === "label" ? 1 : 2} value={fields[key]} readOnly={busy}
        data-initial-focus={initial || undefined} data-limit={limit} aria-describedby={name + "-limit"}
        onChange={(event) => { setFields({ ...fields, [key]: event.target.value }); setError(""); }} />
      <small className={length > limit ? "over-limit" : "muted"} id={name + "-limit"}>{length.toLocaleString()} / {limit.toLocaleString()}</small>
    </div>;
  }

  if (discard) return <Modal title="Keep your unsaved draft?" launcher={launcher} onCancel={() => setDiscard(false)}>
    <p>Closing this editor will discard your changes.</p>
    <div className="button-row">
      <button type="button" onClick={() => setDiscard(false)}>Keep editing</button>
      <button type="button" className="secondary" onClick={() => onDone("", "")}>Discard draft</button>
    </div>
  </Modal>;

  const current = projectFlow(workspace, id);
  function matchesNewStep() {
    const known = new Set(source.queue.map((step) => step.id));
    if (source.current) known.add(source.current.id);
    // Another window may have made the new step current before the refresh.
    return current.queue.some((row) => !known.has(row.id) && row.description === fields.description && row.stop_condition === fields.stop)
      || (current.current && !known.has(current.current.id) && current.action?.description === fields.description
        && current.action.stop_condition === fields.stop);
  }
  const duplicate = notice && (
    draft.kind === "step" && !draft.step && matchesNewStep()
    || draft.kind === "reference" && !draft.item && current.references.some((row) => row.label === fields.label
      && row.location === fields.location && !source.references.some((old) => old.id === row.id)));
  const confirming = draft.kind === "switch" || draft.kind === "remove";
  return <Modal title={title} launcher={launcher} onCancel={cancel}>
    <p className="muted preserve-text">{objective.title}</p>
    <form onSubmit={submit} noValidate>
      {error && <p role="alert" className="field-error">{error}</p>}
      {changed ? <p role="alert" className="field-error">Your focus or the saved item changed. Copy any text you need, then cancel to review the saved records.</p>
        : duplicate ? <p role="status" className="notice">A matching entry was just saved. Cancel to review it before adding another.</p>
        : needsReview ? <p role="status" className="notice">Check saved records before continuing. Your draft is kept.</p>
        : notice && <p role="status" className="notice">{notice}</p>}
      {draft.kind === "step" && <>
        {field("description", "Action", 2000)}
        {field("stop", "Stop condition", 2000, false)}
      </>}
      {draft.kind === "block" && <>
        <p className="preserve-text"><strong>{blockTarget?.description ?? source.action?.description}</strong></p>
        {field("reason", "Blocked reason", 500)}
      </>}
      {draft.kind === "reference" && <>
        {field("label", "Reference label", 120)}
        {field("location", "Location or source", 2000, false)}
        <p className="muted">Save a path, link or note as plain text. References are included in exports.</p>
      </>}
      {draft.kind === "remove" && <>
        <p className="preserve-text"><strong>{draft.item.label}</strong></p>
        <p className="preserve-text">{draft.item.location}</p>
        <p>This removes the saved reference from this objective. Files and other records stay untouched.</p>
      </>}
      {draft.kind === "switch" && <>
        <p className="preserve-text"><strong>{draft.step.description}</strong></p>
        <p className="preserve-text">Stop when · {draft.step.stop_condition}</p>
        {source.action && <p className="preserve-text">Your current action, “{source.action.description}”, will take this step’s place in the queue with its status intact.</p>}
        <p>Your resumption note stays with the objective.</p>
      </>}
      <div className="button-row">
        <button type="submit" disabled={busy || changed || needsReview || !!duplicate}>
          {draft.kind === "step" ? "Save step" : draft.kind === "block" ? "Save blocker" : draft.kind === "reference" ? "Save reference"
            : draft.kind === "switch" ? "Confirm switch" : "Confirm removal"}
        </button>
        {needsReview && !changed && <button type="button" disabled={busy} className="secondary" onClick={refresh}>Refresh and keep draft</button>}
        <button type="button" disabled={busy} className="secondary" data-initial-focus={confirming || undefined} onClick={cancel}>Cancel</button>
      </div>
    </form>
  </Modal>;
}
