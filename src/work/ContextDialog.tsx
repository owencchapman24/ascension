import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import { constraintLimit, contextSource, contextText, type ContextSelection } from "./context";
import "./ContextDialog.css";

interface Props {
  workspace: api.Workspace;
  launcher: HTMLElement;
  busy: boolean;
  run: (task: () => Promise<void>, report: (failure: api.CommandError) => void) => Promise<boolean>;
  onWorkspace: (workspace: api.Workspace) => void;
  onClose: () => void;
}

const initial: ContextSelection = { checkpointId: null, constraints: "", referenceIds: [] };
const referencePageSize = 10;

function snapshot(workspace: api.Workspace) {
  return { generation: workspace.generation, source: contextSource(workspace) };
}

// Even a replacement with the same IDs and revisions must not substitute text.
function unchanged(a: ReturnType<typeof snapshot>, b: ReturnType<typeof snapshot>) {
  return a.generation === b.generation && JSON.stringify(a.source) === JSON.stringify(b.source);
}

export default function ContextDialog({ workspace, launcher, busy, run, onWorkspace, onClose }: Props) {
  const current = useMemo(() => snapshot(workspace), [workspace]);
  const [original, setOriginal] = useState(current);
  const stale = useMemo(() => original !== current && !unchanged(original, current), [original, current]);
  const { source } = original;
  const [selection, setSelection] = useState(initial);
  const [limit, setLimit] = useState(referencePageSize);
  const [preview, setPreview] = useState("");
  const [copied, setCopied] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const output = useRef<HTMLTextAreaElement>(null);
  const firstNewReference = useRef<HTMLInputElement>(null);
  const closeControl = useRef<HTMLButtonElement>(null);
  const dirty = !!selection.constraints && !copied;
  const length = [...selection.constraints].length;
  const selected = new Set(selection.referenceIds);

  useEffect(() => {
    if (limit > referencePageSize) firstNewReference.current?.focus();
  }, [limit]);

  useEffect(() => {
    if (copied && !busy) closeControl.current?.focus();
  }, [copied, busy]);

  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);

  function close() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else onClose();
  }
  function edit() {
    setPreview(""); setCopied(false); setError(""); setNotice("");
  }
  function change(fields: Partial<ContextSelection>) {
    setSelection({ ...selection, ...fields }); setError(""); setNotice("");
  }
  function refresh() {
    if (!current.source || current.source.objectiveId !== source?.objectiveId) return;
    setOriginal(current);
    setSelection({ ...initial, constraints: selection.constraints });
    setLimit(referencePageSize); edit();
    setNotice("Saved action refreshed. Review your constraints and choose any extras again.");
  }

  // Recheck before each step, but only write the string already previewed.
  function checkAndContinue() {
    if (busy || stale || !source) return;
    setError(""); setNotice(""); setCopied(false);
    if (length > constraintLimit || /[\0\uD800-\uDFFF]/u.test(selection.constraints)) {
      setError("Use up to 2,000 characters without null or invalid characters.");
      document.getElementById("context-constraints")?.focus();
      return;
    }
    void run(async () => {
      const latest = await api.loadWorkspace();
      if (!unchanged(original, snapshot(latest))) {
        onWorkspace(latest); setPreview("");
        return;
      }
      if (!preview) {
        setPreview(contextText(source, selection));
        return;
      }
      try {
        await navigator.clipboard.writeText(preview);
        setCopied(true);
      } catch {
        setError("Clipboard access failed. Press Ctrl+C to copy the selected preview, or try again.");
        output.current?.focus();
        output.current?.select();
      }
    }, () => setError("Could not verify the saved context. Your choices are still here. Try again."));
  }

  if (discard) return <Modal title="Discard your constraints?" launcher={launcher} onCancel={() => setDiscard(false)}>
    <p>Closing clears the text you entered for this handoff.</p>
    <div className="button-row">
      <button type="button" onClick={() => setDiscard(false)}>Keep editing</button>
      <button type="button" className="secondary" onClick={onClose}>Discard draft</button>
    </div>
  </Modal>;

  const closeButton = <button ref={closeControl} className="text-button" type="button" disabled={busy} onClick={close}>Close</button>;
  if (!source || stale) return <Modal title="Saved context changed" launcher={launcher} onCancel={close}>
    <p role="alert" className="field-error">Review the saved work before copying.</p>
    {selection.constraints && <label>Draft constraints<textarea readOnly rows={3} value={selection.constraints} /></label>}
    {source && current.source?.objectiveId === source.objectiveId
      ? <p>Refreshing keeps your constraints and clears the checkpoint and reference choices.</p>
      : <p>The original action or focus is unavailable. Copy any draft text you need, then close to review Work.</p>}
    <div className="button-row">
      {source && current.source?.objectiveId === source.objectiveId &&
        <button type="button" disabled={busy} onClick={refresh}>Refresh context</button>}
      {closeButton}
    </div>
  </Modal>;

  if (preview) return <Modal title="Review project context" launcher={launcher} onCancel={close}>
    <div className="context-panel" key="review">
      <p className="muted">Check for private details. Copying replaces your clipboard. Other apps and clipboard history may keep this text.</p>
      <div className="context-heading"><label htmlFor="context-preview">Context preview</label>
        <span className="muted">Plain text · {[...preview].length.toLocaleString()} characters</span></div>
      <textarea id="context-preview" data-initial-focus readOnly spellCheck={false} ref={output} value={preview} />
      {busy && <p className="muted" role="status">Checking saved context and copying…</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {copied && <p role="status" className="notice">Copied to clipboard.</p>}
      <div className="button-row context-copy">
        <button type="button" className="secondary" disabled={busy} onClick={edit}>Edit selection</button>
        {closeButton}
        {/* Keep the write away from the preview target, including rapid repeat clicks. */}
        <button type="button" disabled={busy} onClick={(event) => { if (event.detail <= 1) checkAndContinue(); }}>Copy to clipboard</button>
      </div>
    </div>
  </Modal>;

  return <Modal title="Copy project context" launcher={launcher} onCancel={close}>
    <div className="context-panel" key="choices">
      <p className="muted">Choose what to include. You’ll review the text before copying it.</p>
      {notice && <p role="status" className="notice">{notice}</p>}
      <div className="context-core">
        <h3 className="preserve-text">{source.objective}</h3>
        <p className="preserve-text">{source.action}</p>
        <p className="muted preserve-text">Stop when · {source.stop}</p>
      </div>
      <fieldset className="optional-controls" disabled={busy}>
        <legend className="visually-hidden">Optional details</legend>
        {source.checkpoints.length > 0 && <div className="context-choice">
          <label htmlFor="context-checkpoint">Recent checkpoint <span className="muted">· note only</span></label>
          <select id="context-checkpoint" data-initial-focus value={selection.checkpointId ?? ""}
            onChange={(event) => change({ checkpointId: event.target.value || null })}>
            <option value="">No checkpoint</option>
            {source.checkpoints.map((item) => <option key={item.id} value={item.id}>
              {new Date(item.recordedAt).toLocaleString()} · {[...item.note].slice(0, 72).join("")}{[...item.note].length > 72 ? "…" : ""}
            </option>)}
          </select>
        </div>}
        <div className="context-choice">
          <div className="context-heading">
            <label htmlFor="context-constraints">Constraints <span className="muted">· this copy only</span></label>
            <span id="context-count" className={length > constraintLimit ? "over-limit" : "muted"}>{length.toLocaleString()} / {constraintLimit.toLocaleString()}</span>
          </div>
          <textarea id="context-constraints" data-initial-focus={!source.checkpoints.length || undefined} rows={2}
            placeholder="Optional, e.g. Keep the existing file format." value={selection.constraints}
            aria-describedby="context-count" aria-invalid={length > constraintLimit}
            onChange={(event) => change({ constraints: event.target.value })} />
        </div>
        {source.references.length > 0 && <fieldset className="optional-controls context-choice">
          <legend>References <span className="muted">· {selected.size} selected</span></legend>
          <div className="context-references">
            {source.references.slice(0, limit).map((item, index) => <label className="check-label" key={item.id}>
              <input type="checkbox" id={"context-reference-" + item.id} checked={selected.has(item.id)}
                ref={index === limit - referencePageSize ? firstNewReference : undefined}
                onChange={(event) => change({ referenceIds: event.target.checked
                  ? [...selection.referenceIds, item.id] : selection.referenceIds.filter((id) => id !== item.id) })} />
              <span className="preserve-text"><strong>{item.label}</strong><span className="muted">{item.location}</span></span>
            </label>)}
            {source.references.length > limit && <button type="button" className="text-button small"
              onClick={() => setLimit(limit + referencePageSize)}>Show more references</button>}
          </div>
        </fieldset>}
      </fieldset>
      {busy && <p className="muted" role="status">Checking saved context…</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      <div className="button-row">
        <button type="button" disabled={busy} onClick={checkAndContinue}>Preview context</button>
        {closeButton}
      </div>
    </div>
  </Modal>;
}
