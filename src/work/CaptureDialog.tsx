import { useMemo, useRef, useState } from "react";
import Modal from "../Modal";
import * as api from "../platform/client";
import CaptureEditor, { type CaptureDraft, type CaptureProps } from "./CaptureEditor";
import "./CaptureDialog.css";

type Filter = "inbox" | "organized" | "completed" | "archived" | "all";

const destination = (item: api.Capture) => item.promoted_objective_id ?? item.linked_objective_id;
function matches(item: api.Capture, filter: Filter) {
  if (filter === "all") return true;
  if (filter === "archived") return item.archived;
  if (item.archived) return false;
  if (filter === "completed") return item.completed;
  if (filter === "organized") return !!destination(item);
  return !item.completed && !destination(item);
}
function newestFirst(a: api.Capture, b: api.Capture) {
  return Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id);
}

export function RelatedCaptures({ captures, objectiveId }: { captures: api.Capture[]; objectiveId: string }) {
  const related = useMemo(() => captures.filter((item) => destination(item) === objectiveId).sort(newestFirst), [captures, objectiveId]);
  if (!related.length) return null;
  return <details className="objective-context">
    <summary>Related captures ({related.length})</summary>
    <ul>{related.map((item) => <li className="preserve-text" key={item.id}>{item.text}
      <small className="muted"> · {item.promoted_objective_id ? "Promoted" : "Linked"}{item.completed && " · Done"}{item.archived && " · Archived"}</small>
    </li>)}</ul>
  </details>;
}

interface Props extends CaptureProps {
  quick: boolean;
  onClose: () => void;
  onSaved: () => void;
  onFocus: (id: string) => void;
}

const pageSize = 25;

export default function CaptureDialog(props: Props) {
  const { workspace, launcher, quick, busy, run, onWorkspace, onClose, onSaved, onFocus } = props;
  const [draft, setDraft] = useState<CaptureDraft | null>(quick ? { kind: "create" } : null);
  const [filter, setFilter] = useState<Filter>("inbox");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<api.CommandError | null>(null);
  const [promoted, setPromoted] = useState<string | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    return workspace.inbox.captures.filter((item) => matches(item, filter)
      && (!query || item.text.toLowerCase().includes(query) || item.original_text.toLowerCase().includes(query))).sort(newestFirst);
  }, [workspace.inbox.captures, filter, search]);

  function clearFeedback() {
    setError(null); setNotice(""); setPromoted(null);
  }
  async function change(item: api.Capture, change: api.CaptureChange, message: string) {
    clearFeedback();
    await run(async () => {
      const result = await api.updateCapture({ expected_generation: workspace.generation, capture_id: item.id, change });
      onWorkspace(result.workspace);
      setNotice(message);
    }, setError);
    feedback.current?.focus();
  }
  function edit(next: CaptureDraft) { clearFeedback(); setDraft(next); }
  function saved(result: api.CaptureResult, message: string) {
    onWorkspace(result.workspace);
    if (quick) { onSaved(); return; }
    setNotice(message);
    if (draft?.kind === "promote") setPromoted(result.capture.promoted_objective_id);
    setDraft(null);
  }
  if (draft) return <CaptureEditor {...props} draft={draft} onCancel={quick ? onClose : () => setDraft(null)} onCommit={saved} />;

  const canFocus = (id: string) => workspace.selected_objective_id !== id
    && workspace.daily.objectives.some((entry) => entry.objective_id === id && entry.status === "active");
  return <Modal title="Inbox" launcher={launcher} onCancel={() => { if (!busy) onClose(); }}>
    <div className="inbox-tools">
      <div><label htmlFor="inbox-search">Search captures</label>
        <input type="search" id="inbox-search" data-initial-focus value={search}
          onChange={(event) => { setSearch(event.target.value); setLimit(pageSize); clearFeedback(); }} /></div>
      <div><label htmlFor="inbox-filter">Show</label>
        <select id="inbox-filter" value={filter} onChange={(event) => { setFilter(event.target.value as Filter); setLimit(pageSize); clearFeedback(); }}>
          <option value="inbox">Unprocessed</option><option value="organized">Linked or promoted</option>
          <option value="completed">Completed</option><option value="archived">Archived</option><option value="all">All captures</option>
        </select></div>
    </div>
    <div className="button-row">
      <button type="button" disabled={busy} onClick={() => edit({ kind: "create" })}>New capture</button>
      <button type="button" className="secondary" disabled={busy} onClick={onClose}>Close inbox</button>
    </div>
    <div ref={feedback} tabIndex={-1} className="inbox-feedback">
      {error && <div className="error-banner"><p role="alert">{error.message}</p>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
          onWorkspace(await api.loadWorkspace()); clearFeedback(); setNotice("Inbox reloaded.");
        }, setError)}>Reload inbox</button></div>}
      {notice && <div className="notice"><span role="status">{notice}</span>
        {promoted && canFocus(promoted) && <button type="button" className="text-button" disabled={busy} onClick={() => onFocus(promoted)}>Focus objective</button>}
      </div>}
    </div>
    {!results.length && <p className="muted">{search.trim() ? "No matching captures." : filter === "inbox" ? "Nothing waiting to be organized." : "No captures in this view."}</p>}
    {!!results.length && <ul className="capture-list">{results.slice(0, limit).map((item) => {
      const objective = workspace.objectives.find((entry) => entry.id === destination(item));
      const status = workspace.daily.objectives.find((entry) => entry.objective_id === objective?.id)?.status;
      return <li className="capture-row" data-capture-id={item.id} key={item.id}>
        <div className="muted"><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
          {item.completed && " · Done"}{item.archived && " · Archived"}</div>
        <p className="preserve-text">{item.text}</p>
        {item.original_text !== item.text && <p className="muted preserve-text">Original · {item.original_text}</p>}
        {objective && <p className="muted preserve-text">{item.promoted_objective_id ? "Promoted to" : "Linked to"} {objective.title}
          {status && status !== "active" && " · " + status}</p>}
        <fieldset className="optional-controls" disabled={busy}><legend className="visually-hidden">Capture actions</legend>
          <div className="button-row">
            {!item.archived && <>
              <button type="button" className="small" onClick={() => void change(item, { kind: "complete", completed: !item.completed },
                item.completed ? "Capture reopened." : "Marked done. This has no effect on Build Credits.")}>{item.completed ? "Reopen" : "Mark done"}</button>
              <button type="button" className="small secondary" onClick={() => edit({ kind: "edit", item })}>Edit</button>
              {item.linked_objective_id && <button type="button" className="small secondary" onClick={() => void change(item, { kind: "link", objective_id: null }, "Link removed. The objective is unchanged.")}>Unlink</button>}
              {!objective && !!workspace.objectives.length && <button type="button" className="small secondary" onClick={() => edit({ kind: "link", item })}>Link</button>}
              {!objective && !item.completed && <button type="button" className="small secondary" onClick={() => edit({ kind: "promote", item })}>Promote</button>}
            </>}
            {objective && canFocus(objective.id) && promoted !== objective.id && <button type="button" className="small secondary" onClick={() => onFocus(objective.id)}>Focus objective</button>}
            <button type="button" className="small secondary" onClick={() => void change(item, { kind: "archive", archived: !item.archived },
              item.archived ? "Capture restored." : "Capture archived.")}>{item.archived ? "Restore" : "Archive"}</button>
          </div>
        </fieldset>
      </li>;
    })}</ul>}
    {results.length > limit && <button type="button" className="secondary" onClick={() => setLimit(limit + pageSize)}>Show more</button>}
  </Modal>;
}
