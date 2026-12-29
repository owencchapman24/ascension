import { useEffect, useState, type FormEvent } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import { organizedObjectives } from "./ObjectiveManager";

export type CaptureDraft =
  | { kind: "create" }
  | { kind: "edit" | "link" | "promote"; item: api.Capture };

export interface CaptureProps {
  workspace: api.Workspace;
  launcher: HTMLElement;
  busy: boolean;
  run: (task: () => Promise<void>, report: (error: api.CommandError) => void) => Promise<boolean>;
  onWorkspace: (workspace: api.Workspace) => void;
  onNewProject: () => void;
}

interface Props extends CaptureProps {
  draft: CaptureDraft;
  onCancel: () => void;
  onCommit: (result: api.CaptureResult, message: string) => void;
}

const labels = {
  create: ["Quick capture", "Save capture", "Capture saved on this device."],
  edit: ["Edit capture", "Save changes", "Changes saved."],
  link: ["Link a capture", "Link objective", "Capture linked. Your saved action is unchanged."],
  promote: ["Promote to an objective", "Create objective", "Objective created with a draft criterion. Your focus is unchanged."],
};

type Request = api.CreateCaptureInput | api.PromoteCaptureInput | api.UpdateCaptureInput;
function send(input: Request) {
  if ("change" in input) return api.updateCapture(input);
  if ("capture_id" in input) return api.promoteCapture(input);
  return api.createCapture(input);
}

export default function CaptureEditor({ workspace, launcher, busy, draft, run, onCancel, onCommit, onWorkspace, onNewProject }: Props) {
  const item = draft.kind === "create" ? undefined : draft.item;
  const [heading, submitLabel, message] = labels[draft.kind];
  const [text, setText] = useState(item?.text ?? "");
  const [title, setTitle] = useState(item?.text ?? "");
  const [criterion, setCriterion] = useState("");
  const [projectId, setProjectId] = useState("");
  const [objectiveId, setObjectiveId] = useState("");
  const [generation, setGeneration] = useState(workspace.generation);
  const [pending, setPending] = useState<Request | null>(null);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [review, setReview] = useState("");
  const saved = item && workspace.inbox.captures.find((entry) => entry.id === item.id);
  // A refresh can make the original action unavailable. Never turn Link into
  // a replacement or prevent exact replay of an unconfirmed promotion.
  function unavailableReason() {
    if (!item || pending) return "";
    if (!saved) return "This capture is missing. Copy your draft before closing.";
    if (saved.archived) return "This capture was archived. Restore it in the inbox before making changes.";
    if (draft.kind === "link" || draft.kind === "promote") {
      if (saved.promoted_objective_id) return "This capture was already promoted. Review it in the inbox.";
      if (saved.linked_objective_id) return "This capture is already linked. Review the link in the inbox and unlink it before choosing another objective.";
      if (draft.kind === "promote" && saved.completed) return "This capture was completed. Reopen it in the inbox before promoting it.";
    }
    return "";
  }
  const unavailable = unavailableReason();
  const dirty = !!pending || text !== (item?.text ?? "") || (draft.kind === "promote" && title !== draft.item.text)
    || !!criterion || !!projectId || !!objectiveId;
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  function cancel() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else onCancel();
  }

  function validate(id: string, label: string, value: string, max: number) {
    if (value.trim() && !value.includes("\0") && [...value].length <= max) return true;
    setError(label + " needs a nonempty value of at most " + max.toLocaleString() + " characters without null characters.");
    document.getElementById(id)?.focus();
    return false;
  }
  function request(): Request | null {
    const expected_generation = generation;
    if (draft.kind === "promote") {
      if (!workspace.projects.some((project) => project.id === projectId)) {
        setError("Choose an existing project."); document.getElementById("capture-project")?.focus(); return null;
      }
      if (!validate("capture-title", "Objective", title, 500) || !validate("capture-criterion", "Criterion", criterion, 2000)) return null;
      return { expected_generation, command_id: crypto.randomUUID(), capture_id: draft.item.id, project_id: projectId, title, criterion };
    }
    if (draft.kind === "link") {
      if (!workspace.objectives.some((objective) => objective.id === objectiveId)) {
        setError("Choose an existing objective."); document.getElementById("capture-objective")?.focus(); return null;
      }
      return { expected_generation, capture_id: draft.item.id, change: { kind: "link", objective_id: objectiveId } };
    }
    if (!validate("capture-text", "Capture", text, 1000)) return null;
    if (draft.kind === "create") return { expected_generation, command_id: crypto.randomUUID(), text };
    return { expected_generation, capture_id: draft.item.id, change: { kind: "edit", text } };
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || stale || unavailable) return;
    const input = pending ?? request();
    if (!input) return;
    setError("");
    void run(async () => onCommit(await send(input), message), (failure) => {
      // Keep the original command ID, generation and payload together until a
      // definitive response. A new intent here could duplicate a committed save.
      const uncertain = "command_id" in input && !["conflict", "invalid_input", "command_conflict"].includes(failure.code);
      setPending(uncertain ? input : null);
      setStale(failure.code === "conflict");
      setError(failure.message + (uncertain ? " Save unconfirmed. Retry the same request to check it safely." : " Your draft is kept."));
    });
  }
  function refresh() {
    void run(async () => {
      const next = await api.loadWorkspace();
      onWorkspace(next);
      setGeneration(next.generation); setError(""); setStale(false);
      const current = next.inbox.captures.find((entry) => entry.id === item?.id);
      setReview(current && (current.revision !== item?.revision || current.text !== item?.text) ? "The capture changed. Review the saved text before continuing. " + current.text
        : "Saved records refreshed. Review your draft before saving.");
    }, (failure) => setError(failure.message));
  }

  if (discard) return <Modal title="Keep your unsaved draft?" launcher={launcher} onCancel={() => setDiscard(false)}>
    <p>{pending ? "The save may already have succeeded. Discarding loses the option to retry this exact request." : "Closing this editor will discard your changes."}</p>
    <div className="button-row">
      <button type="button" onClick={() => setDiscard(false)}>Keep editing</button>
      <button type="button" className="secondary" onClick={onCancel}>Discard draft</button>
    </div>
  </Modal>;

  const noProject = draft.kind === "promote" && !workspace.projects.length && !dirty;
  return <Modal title={heading} launcher={launcher} onCancel={cancel}>
    {noProject ? <>
      <p>Create a project first, then return to the inbox to promote this capture.</p>
      <div className="button-row"><button type="button" onClick={onNewProject}>Create a project</button>
        <button type="button" className="secondary" onClick={onCancel}>Back to inbox</button></div>
    </> : <form onSubmit={submit} noValidate>
      {error && <p role="alert" className="field-error">{error}</p>}
      {(unavailable || review) && <p role="status" className="notice preserve-text">{unavailable || review}</p>}
      {(draft.kind === "create" || draft.kind === "edit") && <div className="field">
        <label htmlFor="capture-text">{draft.kind === "create" ? "What do you want to remember?" : "Capture text"}</label>
        <input data-initial-focus id="capture-text" autoComplete="off" required readOnly={busy || !!pending} aria-describedby="capture-hint"
          value={text} onChange={(event) => setText(event.target.value)} />
        <small id="capture-hint" className="muted">Enter to save · {[...text].length.toLocaleString()} / 1,000</small>
      </div>}
      {draft.kind === "link" && <div className="field">
        <p className="preserve-text">{draft.item.text}</p>
        <label htmlFor="capture-objective">Existing objective</label>
        <select data-initial-focus id="capture-objective" value={objectiveId} disabled={busy} required onChange={(event) => setObjectiveId(event.target.value)}>
          <option value="">Choose an objective</option>
          {organizedObjectives(workspace).map(({ objective, organization }) => <option key={objective.id} value={objective.id}>
            {workspace.projects.find((project) => project.id === objective.project_id)?.title} · {objective.title}{organization.status !== "active" && " (" + organization.status + ")"}
          </option>)}
        </select>
        <p className="muted field-hint">Linking adds context. It leaves your focus and next action in place.</p>
      </div>}
      {draft.kind === "promote" && <>
        <div className="field"><label htmlFor="capture-project">Destination project</label>
          <select data-initial-focus id="capture-project" required disabled={busy || !!pending} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">Choose a project</option>
            {workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
          </select></div>
        <div className="field"><label htmlFor="capture-title">Objective title</label>
          <input id="capture-title" required value={title} readOnly={busy || !!pending} onChange={(event) => setTitle(event.target.value)} />
          <small className="muted">{[...title].length.toLocaleString()} / 500</small></div>
        <div className="field"><label htmlFor="capture-criterion">How will you recognize the outcome?</label>
          <textarea id="capture-criterion" rows={3} required value={criterion} readOnly={busy || !!pending} onChange={(event) => setCriterion(event.target.value)} />
          <small className="muted">{[...criterion].length.toLocaleString()} / 2,000</small></div>
        <p className="muted">This permanently connects the capture to a new objective. Its criterion starts as a draft. Your focus stays in place.</p>
      </>}
      <div className="button-row">
        <button type="submit" disabled={busy || stale || !!unavailable}>{busy ? "Saving…" : pending ? "Retry same request" : submitLabel}</button>
        {stale && <button type="button" disabled={busy} onClick={refresh}>Refresh and keep draft</button>}
        <button type="button" className="secondary" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
      {draft.kind === "create" && <p className="muted field-hint">From Work, press Ctrl+Shift+Space to capture another thought.</p>}
    </form>}
  </Modal>;
}
