import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { version } from "../package.json";
import * as api from "./platform/client";
import type { CommandError, ImportPreview, Objective, Project, Workspace } from "./platform/client";
import ProgressPanel from "./progress/ProgressPanel";
import StudyPanel from "./study/StudyPanel";
import WorldPanel from "./study/WorldPanel";
import DailyWork from "./work/DailyWork";
import BackupPanel from "./work/BackupPanel";
import ObjectiveManager, { organizedObjectives } from "./work/ObjectiveManager";
import Modal from "./Modal";
import CaptureDialog, { RelatedCaptures } from "./work/CaptureDialog";
import FlowDialog, { StepStatus } from "./work/FlowDialog";
import ContextDialog from "./work/ContextDialog";
import RoutineDialog from "./work/RoutineDialog";
import WeeklyReviewDialog from "./work/WeeklyReviewDialog";
import { savedWorkVersion } from "./work/flow";
import { focusDraft, focused, usePanelDraft, useUnloadWarning } from "./work/drafts";
import "./App.css";

const RiverReach = lazy(() => import("./world/RiverReach"));

type Editor =
  | { kind: "project"; id: string | null; title: string; original?: Project }
  | { kind: "objective"; id: string | null; project_id: string; title: string; criterion: string; original?: Objective; locked: boolean }
  | { kind: "work"; objective_id: string; description: string; stop_condition: string; note: string; savedVersion: string };
type Guard = { drafts: string[]; action: () => void; description: string; onKeep?: () => void };
type ValidationError = { message: string; field: string };

function TextField({ id, label, value, limit, error, multiline = false, optional = false, onChange }: {
  id: string; label: string; value: string; limit: number; error?: string; multiline?: boolean; optional?: boolean; onChange: (value: string) => void;
}) {
  const props = {
    id, value, required: !optional,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error ${id}-help` : `${id}-help`,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
  };
  return <div className="field"><label htmlFor={id}>{label}{optional && <span className="muted"> (optional)</span>}</label>
    {error && <p id={`${id}-error`} role="alert" className="field-error">{error}</p>}
    {multiline ? <textarea {...props} rows={id === "note" ? 5 : 3} /> : <input {...props} type="text" />}
    <small id={`${id}-help`} className={[...value].length > limit ? "over-limit" : "muted"}>{[...value].length.toLocaleString()} / {limit.toLocaleString()} characters</small>
  </div>;
}

function validateEditor(editor: Editor): ValidationError | null {
  const fields: Array<[string, string, string, number, boolean]> = editor.kind === "project"
    ? [["Project name", "project-title", editor.title, 120, true]]
    : editor.kind === "objective"
      ? [["Objective", "objective-title", editor.title, 500, true], ["Criterion", "criterion", editor.criterion, 2000, true]]
      : [["Next action", "description", editor.description, 2000, true], ["Stop condition", "stop-condition", editor.stop_condition, 2000, true], ["Resumption note", "note", editor.note, 8000, false]];
  for (const [label, field, value, limit, required] of fields) {
    if (required && !value.trim()) return { message: `${label} needs a nonempty value.`, field };
    if (value.includes("\0")) return { message: `${label} cannot contain a null character.`, field };
    if ([...value].length > limit) return { message: `${label} must be ${limit.toLocaleString()} characters or fewer.`, field };
  }
  return null;
}

function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [projectId, setProjectId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const reads = useRef(0);
  const [error, setError] = useState<CommandError | null>(null);
  const [loadError, setLoadError] = useState<CommandError | null>(null);
  const visibleError = error ?? loadError;
  const [validationError, setValidationError] = useState<ValidationError | null>(null);
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [baseline, setBaseline] = useState("");
  const [guard, setGuard] = useState<Guard | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const { dirty: progressDirty, onDirtyChange: setProgressDirty, stale: staleProgress } = usePanelDraft(workspace, "progress");
  const { dirty: studyDirty, onDirtyChange: setStudyDirty, stale: staleStudy } = usePanelDraft(workspace, "study");
  const [dailyDirty, setDailyDirty] = useState(false);
  const [dailyContext, setDailyContext] = useState<Objective | null>(null);
  const [worldDirty, setWorldDirty] = useState(false);
  const [worldBusy, setWorldBusy] = useState(false);
  const [worldModal, setWorldModal] = useState(false);
  const [identityModal, setIdentityModal] = useState(false);
  const [worldEpoch, setWorldEpoch] = useState(0);
  const [view, setView] = useState<"work" | "world" | "chronicle">("work");
  const [inbox, setInbox] = useState<{ quick: boolean; launcher: HTMLElement } | null>(null);
  const [flow, setFlow] = useState<{ objective: Objective; launcher: HTMLElement } | null>(null);
  const [routineLauncher, setRoutineLauncher] = useState<HTMLElement | null>(null);
  const [reviewLauncher, setReviewLauncher] = useState<HTMLElement | null>(null);
  const [contextLauncher, setContextLauncher] = useState<HTMLElement | null>(null);
  const [worldVisited, setWorldVisited] = useState(false);
  const worldButton = useRef<HTMLButtonElement>(null);
  const [progressEpoch, setProgressEpoch] = useState(0);
  const editorRef = useRef<HTMLElement>(null);
  const errorNoticeRef = useRef<HTMLDivElement>(null);
  const previousEditorKey = useRef("");
  const editorKey = editor ? `${editor.kind}:${"id" in editor ? editor.id : editor.objective_id}` : "";
  const dirty = editor !== null && JSON.stringify(editor) !== baseline;
  const selected = workspace ? focused(workspace) : undefined;
  const progressObjective = staleProgress ? focused(staleProgress) : selected;
  const studyObjective = staleStudy ? focused(staleStudy) : selected;
  // This is temporary editor context, never persisted focus. An authoritative
  // refresh may move or remove focus while the original draft still needs care.
  const dailyObjective = dailyContext
    ? workspace?.objectives.find((item) => item.id === dailyContext.id) ?? dailyContext
    : selected;
  const onDailyDirty = useCallback((next: boolean) => {
    setDailyDirty(next);
    setDailyContext((previous) => next ? previous ?? dailyObjective ?? null : null);
  }, [dailyObjective]);
  const project = workspace?.projects.find((item) => item.id === projectId);
  const action = workspace?.actions.find((item) => item.objective_id === selected?.id);
  const currentStep = workspace?.flow.steps.find((item) => item.current_action_id === action?.id);
  const referenceCount = workspace?.flow.references.filter((item) => item.objective_id === selected?.id).length;
  const changedWork = editor?.kind === "work" && workspace && (!workspace.objectives.some((item) => item.id === editor.objective_id)
    || savedWorkVersion(workspace, editor.objective_id) !== editor.savedVersion);
  const changedProject = editor?.kind === "project" && editor.original
    && JSON.stringify(workspace?.projects.find(row => row.id === editor.id)) !== JSON.stringify(editor.original);
  const changedObjective = editor?.kind === "objective" && (
    !workspace?.projects.some(row => row.id === editor.project_id)
    || (editor.original && (JSON.stringify(workspace.objectives.find(row => row.id === editor.id)) !== JSON.stringify(editor.original)
      || workspace.progress.criteria.some(row => row.parent_id === editor.id && row.state === "locked") !== editor.locked)));
  const changedEditor = changedWork || changedProject || changedObjective;
  const note = workspace?.notes.find((item) => item.objective_id === selected?.id);
  const lastCheckpoint = workspace?.daily.checkpoints.filter((item) => item.objective_id === selected?.id).slice(-1)[0];
  const lastConfirmed = [action?.updated_at, note?.updated_at, lastCheckpoint?.recorded_at].filter((value): value is string => !!value).sort().reverse()[0];
  const activeStudy = workspace?.study.manifests.find((item) => item.status === "active");
  const canOpenTools = !!workspace && view === "work" && !inbox && !flow && !contextLauncher && !routineLauncher && !reviewLauncher && !editor && !guard && !preview
    && !busy && !worldBusy && !worldModal && !identityModal && !dailyDirty && !progressDirty && !studyDirty;

  const workDraft = editor ? (editor.kind === "work" ? "Next action and note" : editor.kind === "project" ? "Project" : "Objective")
    : dailyDirty ? "Daily work" : progressDirty ? "Evidence review" : studyDirty ? "Opportunity or study" : null;
  const workDirty = dirty || dailyDirty || progressDirty || studyDirty;
  useUnloadWarning(workDirty || worldDirty);
  const [resume, setResume] = useState<"work" | "world" | null>(null);
  useEffect(() => {
    if (resume && !busy && !worldBusy) {
      if (resume === view && !guard && !preview && !identityModal) focusDraft(resume);
      setResume(null);
    }
  }, [resume, view, guard, preview, busy, worldBusy, identityModal]);

  function openWorld() {
    setView("world");
    setWorldVisited(true);
  }

  function openInbox(quick: boolean, launcher: HTMLElement) {
    setInbox({ quick, launcher });
    setNotice("");
  }
  useEffect(() => {
    if (!canOpenTools) return;
    const quickCapture = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || !event.ctrlKey || !event.shiftKey
        || event.altKey || event.metaKey || event.key !== " ") return;
      const focused = document.activeElement;
      if (focused?.closest("input, textarea, select, [contenteditable], [role=dialog], form")) return;
      event.preventDefault();
      const launcher = focused instanceof HTMLElement && focused !== document.body ? focused : document.getElementById("quick-capture");
      if (launcher) openInbox(true, launcher);
    };
    window.addEventListener("keydown", quickCapture);
    return () => window.removeEventListener("keydown", quickCapture);
  }, [canOpenTools]);

  function adopt(next: Workspace, preferredProject?: string) {
    reads.current++;
    setWorkspace(next);
    setLoadError(null);
    setProjectId((previous) => next.objectives.find((item) => item.id === next.selected_objective_id)?.project_id
      ?? (next.projects.some((item) => item.id === preferredProject) ? preferredProject! : next.projects.some((item) => item.id === previous) ? previous : next.projects[0]?.id ?? ""));
  }

  useEffect(() => {
    let active = true;
    api.loadWorkspace().then((next) => { if (active) adopt(next); }, (cause: unknown) => { if (active) setLoadError(api.normalizeError(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!workspace?.study.opportunities.length) return;
    let cancelled = false;
    let timer: number | undefined;
    const boundaries = workspace.study.opportunities.flatMap((item) => [Date.parse(item.cue_at) - 60_000, Date.parse(item.cue_at), Date.parse(item.cue_at) + item.window_seconds * 1000]);
    boundaries.sort((a, b) => a - b);
    function schedule() {
      const now = Date.now();
      const next = boundaries.find(time => time > now);
      timer = next === undefined ? undefined : window.setTimeout(refresh, Math.min(next - now + 100, 2_147_483_647));
    }
    const refresh = () => {
      window.clearTimeout(timer);
      if (cancelled || document.visibilityState === "hidden") return;
      if (lock.current) { timer = window.setTimeout(refresh, 250); return; }
      // Keep the next cue scheduled even if this read fails or another
      // operation supersedes it without replacing the current workspace.
      schedule();
      const sequence = ++reads.current;
      const current = () => !cancelled && reads.current === sequence && !lock.current;
      void api.loadWorkspace().then(value => { if (current()) adopt(value); })
        .catch((cause: unknown) => { if (current()) setError(api.normalizeError(cause)); });
    };
    schedule();
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", refresh);
    return () => { cancelled = true; if (timer) window.clearTimeout(timer); document.removeEventListener("visibilitychange", visible); window.removeEventListener("focus", refresh); };
  }, [workspace]);
  useEffect(() => {
    if (editorKey) editorRef.current?.querySelector<HTMLElement>("input, textarea")?.focus();
    else if (previousEditorKey.current) document.getElementById("work-heading")?.focus();
    previousEditorKey.current = editorKey;
  }, [editorKey]);
  useEffect(() => {
    if (validationError) document.getElementById(`${validationError.field}-error`)?.scrollIntoView?.({ block: "nearest" });
  }, [validationError]);
  useEffect(() => {
    if (visibleError && !editor && !preview) errorNoticeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [visibleError, editor, preview]);

  async function perform(task: () => Promise<void>, report: (error: CommandError) => void = setError) {
    if (lock.current) return false;
    reads.current++;
    lock.current = true; setBusy(true); setError(null); setNotice("");
    try { await task(); return true; } catch (cause: unknown) { report(api.normalizeError(cause)); return false; }
    finally { lock.current = false; setBusy(false); }
  }

  function resetProgressDraft() { setProgressEpoch((value) => value + 1); setProgressDirty(false); setStudyDirty(false); setDailyDirty(false); setDailyContext(null); }
  function resetWorldDraft() { setWorldEpoch((value) => value + 1); setWorldDirty(false); }
  function protectedAction(description: string, task: () => void, onKeep?: () => void, includesWorld = false) {
    const drafts: string[] = [];
    if (workDirty && workDraft) drafts.push(workDraft);
    if (includesWorld && worldDirty) drafts.push("River Reach layout");
    if (drafts.length) setGuard({ drafts, description, action: task, onKeep });
    else task();
  }
  function openEditor(next: Editor) {
    protectedAction("Opening another editor", () => {
      resetProgressDraft();
      setEditor(next); setBaseline(JSON.stringify(next)); setError(null); setValidationError(null); setNotice("");
    });
  }
  function updateEditor(next: Editor) {
    setEditor(next);
    setValidationError(null);
  }
  function fieldError(id: string) { return validationError?.field === id ? validationError.message : undefined; }
  function editProject(item?: Project) { openEditor({ kind: "project", original: item, id: item?.id ?? null, title: item?.title ?? "" }); }
  function editObjective(item?: Objective) { openEditor({ kind: "objective", original: item,
    locked: !!item && !!workspace?.progress.criteria.some(row => row.parent_id === item.id && row.state === "locked"), id: item?.id ?? null, project_id: item?.project_id ?? projectId, title: item?.title ?? "", criterion: item?.criterion ?? "" }); }
  function editWork() {
    if (!selected || !workspace) return;
    openEditor({ kind: "work", objective_id: selected.id, description: action?.description ?? "", stop_condition: action?.stop_condition ?? "", note: note?.text ?? "",
      savedVersion: savedWorkVersion(workspace, selected.id) });
  }
  function reload() {
    protectedAction("Reloading saved records", () => void perform(async () => {
      const next = await api.loadWorkspace(); adopt(next); resetProgressDraft(); resetWorldDraft(); setEditor(null); setPreview(null); setNotice("Saved records reloaded.");
    }), undefined, true);
  }
  function changeSelection(id: string | null, preferredProject?: string) {
    if (!workspace) return;
    protectedAction("Switching objectives", () => void perform(async () => {
      adopt(await api.selectObjective({ expected_generation: workspace.generation, id }), preferredProject);
      resetProgressDraft();
      setEditor(null);
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!workspace || !editor || lock.current || changedEditor) return;
    setValidationError(null);
    setError(null);
    const invalid = validateEditor(editor);
    if (invalid) { setValidationError(invalid); document.getElementById(invalid.field)?.focus(); return; }
    await perform(async () => {
      const expected_generation = workspace.generation;
      let next: Workspace;
      if (editor.kind === "project") {
        next = editor.id ? await api.updateProject({ expected_generation, id: editor.id, title: editor.title }) : await api.createProject({ expected_generation, title: editor.title });
      } else if (editor.kind === "objective") {
        next = editor.id ? await api.updateObjective({ expected_generation, id: editor.id, title: editor.title, criterion: editor.criterion }) : await api.createObjective({ expected_generation, project_id: editor.project_id, title: editor.title, criterion: editor.criterion });
      } else {
        next = await api.saveWork({ expected_generation, objective_id: editor.objective_id, description: editor.description, stop_condition: editor.stop_condition, note: editor.note || null });
      }
      const newProject = editor.kind === "project" && !editor.id ? next.projects.find((item) => !workspace.projects.some((old) => old.id === item.id))?.id : undefined;
      adopt(next, newProject); setEditor(null); setNotice(editor.kind === "work" ? "Next action and note saved on this device." : editor.kind === "project" ? "Project saved on this device." : "Objective and criterion saved on this device.");
    });
  }

  function restore() {
    if (!preview) return;
    protectedAction("Replacing local records", () => void perform(async () => {
      const result = await api.restoreImport({ token: preview.token, expected_generation: preview.generation });
      adopt(result.workspace); resetProgressDraft(); resetWorldDraft(); setEditor(null); setPreview(null);
      setNotice(result.unchanged ? "This export already matches your saved records. No changes were needed." : result.backup_created ? "Records restored. A backup of the previous local records was created on this device." : "Records restored on this device.");
    }), () => setPreview(null), true);
  }

  const errorNotice = visibleError && (
    <div className="error-banner" ref={errorNoticeRef}>
      <p role="alert">{visibleError.message}</p>
      {visibleError.code === "conflict" && <p>Your saved records changed. Review the latest version before trying again.</p>}
      {editor && (editor.kind === "work" || editor.id) && !changedEditor && (visibleError.code === "conflict" || visibleError.code === "connection_error") &&
        <button type="button" className="secondary" disabled={busy || !!guard} onClick={() => void perform(async () => {
          adopt(await api.loadWorkspace());
          setResume("work");
        })}>Check saved version</button>}
      <button type="button" className="secondary" disabled={busy || !!guard} onClick={reload}>
        {workspace ? "Reload saved records" : "Retry connection"}
      </button>
      {!workspace && <button type="button" className="secondary" disabled={busy} onClick={() => void perform(async () => { const result = await api.exportRecovery(); if (result) setNotice(`Recovery copy exported to ${result.file_name}. Import it into a fresh isolated profile to recover your records.`); })}>Export recovery copy</button>}
    </div>
  );

  return (
    <>
    <main className="work-shell" inert={!!inbox || !!flow || !!contextLauncher || !!routineLauncher || !!reviewLauncher || identityModal}>
      <header className="app-header">
        <div><p className="eyebrow">Your local workspace</p><h1>Ascension</h1></div>
        <span className="local-label">Stored on this device <span>v{version}</span></span>
      </header>
      {workspace && <nav className="app-navigation" aria-label="Workspace views">
        <button type="button" disabled={worldModal || !!guard || !!preview} className={view === "work" ? "" : "secondary"} aria-current={view === "work" ? "page" : undefined} onClick={() => setView("work")}>Work</button>
        <button type="button" ref={worldButton} disabled={worldModal || !!guard || !!preview} className={view === "world" ? "" : "secondary"} aria-current={view === "world" ? "page" : undefined} onClick={openWorld}>World</button>
        <button type="button" disabled={worldModal || !!guard || !!preview} className={view === "chronicle" ? "" : "secondary"} aria-current={view === "chronicle" ? "page" : undefined} onClick={() => { setView("chronicle"); setWorldVisited(true); }}>Chronicle</button>
        {view === "work" && <div className="capture-controls">
          <button type="button" className="secondary" aria-haspopup="dialog" disabled={!canOpenTools}
            onClick={(event) => setReviewLauncher(event.currentTarget)}>Weekly review</button>
          <button type="button" className="secondary" aria-haspopup="dialog" disabled={!canOpenTools}
            onClick={(event) => { setRoutineLauncher(event.currentTarget); setNotice(""); }}>Routines</button>
          <button type="button" className="secondary" disabled={!canOpenTools} onClick={(event) => openInbox(false, event.currentTarget)}>Inbox</button>
          <button type="button" className="secondary" id="quick-capture" disabled={!canOpenTools} aria-keyshortcuts="Control+Shift+Space"
            title="Ctrl+Shift+Space" onClick={(event) => openInbox(true, event.currentTarget)}>Quick capture</button>
        </div>}
      </nav>}
      {(workDraft || (worldDirty && !activeStudy)) && <aside className="draft-bar" aria-label="Open drafts">
        <div>
          <strong>{workDraft && worldDirty && !activeStudy ? "Two open drafts" : "Open draft"}</strong>
          <span>{[workDraft, worldDirty && !activeStudy && "River Reach layout"].filter(Boolean).join(" · ")}</span>
        </div>
        <div className="button-row">
          {workDraft && <button type="button" className="small secondary" disabled={busy || worldBusy || worldModal || !!guard || !!preview}
            onClick={() => { setView("work"); setResume("work"); }}>Resume Work draft</button>}
          {worldDirty && !activeStudy && <button type="button" className="small secondary" disabled={busy || worldBusy || worldModal || !!guard || !!preview}
            onClick={() => { openWorld(); setResume("world"); }}>Resume layout draft</button>}
        </div>
      </aside>}
      {loading && <p role="status">Opening your saved workspace...</p>}
      {!editor && !preview && errorNotice}
      {notice && <p role="status" className="notice">{notice}</p>}
      {busy && <p role="status" className="muted">Waiting for the desktop app...</p>}
      {workspace && (
        <fieldset className="workspace-controls" disabled={busy || worldBusy || !!guard || !!preview}>
          <legend className="visually-hidden">Workspace</legend>
          <div hidden={view !== "work"}>
          <section className="work-panel" aria-labelledby="work-heading">
            <div className="section-heading">
              <h2 id="work-heading" tabIndex={-1}>Work</h2>
              {selected && (
                <button type="button" className="secondary" onClick={editWork}>
                  {action ? "Edit next action and note" : "Add next action"}
                </button>
              )}
            </div>
            {!selected ? (
              <div className="empty-state">
                <h3>Start with a clear next step</h3>
                <p>{workspace.projects.length
                  ? workspace.objectives.length && !workspace.daily.objectives.some((item) => item.status === "active")
                    ? "No active objective is focused. Reactivate or restore one under Manage objectives and priority, or create a new objective."
                    : "Choose or create a bounded objective, then save one concrete next action."
                  : "Create a project, then add a bounded objective and a concrete next action."}</p>
                {!workspace.projects.length && (
                  <button type="button" onClick={() => editProject()}>Create your first project</button>
                )}
              </div>
            ) : (
              <>
                <p className="focused-objective"><strong>{selected.title}</strong> <span className="muted">· {workspace.projects.find((item) => item.id === selected.project_id)?.title}</span></p>
                {action ? (
                  <div className="saved-action">
                    <p className="eyebrow">Saved next action</p>
                    <h3 className="preserve-text" tabIndex={-1}>{action.description}</h3>
                    {currentStep && currentStep.status !== "ready" && <StepStatus step={currentStep} />}
                    <p className="detail-label">Stop condition</p>
                    <p className="preserve-text">{action.stop_condition}</p>
                  </div>
                ) : (
                  <p className="empty-action">No next action saved yet. Describe one concrete action and where you will stop.</p>
                )}
                <div className="saved-note">
                  <h3>Resumption note</h3>
                  <p className={note ? "preserve-text" : "muted"}>{note?.text ?? "No resumption note saved."}</p>
                </div>
                {lastConfirmed && <p className="last-confirmed muted">Last confirmed update: <time dateTime={lastConfirmed}>{new Date(lastConfirmed).toLocaleString()}</time></p>}
                <div className="flow-launch">
                  <button id="project-flow" type="button" className="small secondary" disabled={!canOpenTools} aria-haspopup="dialog"
                    aria-describedby="flow-summary" onClick={(event) => { setFlow({ objective: selected, launcher: event.currentTarget }); setNotice(""); }}>Project flow</button>
                  <span className="muted" id="flow-summary">
                    {workspace.flow.steps.filter((item) => item.objective_id === selected.id && item.position !== null).length} queued
                    {" · "}{referenceCount} {referenceCount === 1 ? "reference" : "references"}
                  </span>
                  {action && <button type="button" className="small secondary" disabled={!canOpenTools} aria-haspopup="dialog"
                    onClick={(event) => { setContextLauncher(event.currentTarget); setNotice(""); }}>Copy project context</button>}
                </div>
                <details className="objective-context">
                  <summary>Objective and criterion</summary>
                  <h3 className="preserve-text">{selected.title}</h3>
                  <p className="detail-label">Criterion</p>
                  <p className="preserve-text">{selected.criterion}</p>
                </details>
                <RelatedCaptures captures={workspace.inbox.captures} objectiveId={selected.id} />
              </>
            )}
            {!editor && dailyObjective && <fieldset className="optional-controls" disabled={progressDirty || studyDirty}><legend className="visually-hidden">Daily work controls</legend>
              {dailyContext && dailyContext.id !== workspace.selected_objective_id && <p role="status" className="notice">Your unsaved work still belongs to {dailyContext.title}. {workspace.objectives.some((item) => item.id === dailyContext.id)
                ? `Saved focus has changed${selected ? ` to ${selected.title}` : " to no active objective"}. Finish or discard this draft when ready.`
                : "That objective is no longer in saved records. Your draft remains here to copy or discard."}</p>}
              <DailyWork key={`daily:${dailyObjective.id}:${progressEpoch}`} workspace={workspace} objective={dailyObjective} busy={busy} onDirtyChange={onDailyDirty} onSelect={changeSelection}
                onMutation={(task, message) => perform(async () => { adopt(await task()); setNotice(message); })} /></fieldset>}
          </section>
          <section className="chooser" aria-label="Choose your work">
            <div className="chooser-field">
              <label htmlFor="project-select">Project</label>
              <select id="project-select" value={projectId} disabled={!workspace.projects.length} onChange={(event) => {
                const id = event.target.value;
                changeSelection(organizedObjectives(workspace).find((item) => item.objective.project_id === id && item.organization.status === "active")?.objective.id ?? null, id);
              }}>
                <option value="" disabled>No project yet</option>
                {workspace.projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
              <div className="button-row">
                <button type="button" className="secondary small" onClick={() => editProject()}>New project</button>
                {project && <button type="button" className="secondary small" onClick={() => editProject(project)}>Edit project</button>}
              </div>
            </div>
            <div className="chooser-field">
              <label htmlFor="objective-select">Parent objective</label>
              <select id="objective-select" value={selected?.id ?? ""}
                disabled={!workspace.objectives.some((item) => item.project_id === projectId)}
                onChange={(event) => changeSelection(event.target.value || null)}>
                <option value="">Choose an objective</option>
                {organizedObjectives(workspace).filter((item) => item.objective.project_id === projectId && item.organization.status === "active").map(({ objective: item }) => (
                  <option key={item.id} value={item.id}>{item.title}</option>
                ))}
              </select>
              {project && (
                <div className="button-row">
                  <button type="button" className="secondary small" onClick={() => editObjective()}>New objective</button>
                  {selected && <button type="button" className="secondary small" onClick={() => editObjective(selected)}>Edit objective</button>}
                </div>
              )}
            </div>
          </section>
          <fieldset className="optional-controls" disabled={!!editor || dailyDirty || progressDirty || studyDirty}><legend className="visually-hidden">Objective organization controls</legend><ObjectiveManager workspace={workspace} busy={busy} onSelect={changeSelection} onMutation={(task, message) => perform(async () => { adopt(await task()); setNotice(message); })} /></fieldset>
          {(staleProgress || staleStudy) && <p role="alert" className="notice">
            This draft uses earlier records{(staleProgress ? progressObjective : studyObjective) && <> for <strong>{(staleProgress ? progressObjective : studyObjective)?.title}</strong></>}.
            {" "}Copy any text you need, then discard the draft to use current records.
          </p>}
          {progressObjective && !editor && <fieldset className="optional-controls" disabled={studyDirty || dailyDirty}>
            <legend className="visually-hidden">Progress and evidence controls</legend>
            <ProgressPanel key={`${progressObjective.id}:${progressEpoch}`} objective={progressObjective} busy={busy}
            workspace={staleProgress ? { ...workspace, progress: staleProgress.progress } : workspace} staleDraft={!!staleProgress}
            onVisitWorld={() => { if (!activeStudy) { worldButton.current?.focus(); openWorld(); } }}
            onDirtyChange={setProgressDirty} onMutation={(task, message) => staleProgress ? Promise.resolve(false) : perform(async () => { adopt(await task()); setNotice(message); })} /></fieldset>}
          {!editor && <fieldset className="optional-controls" disabled={progressDirty || dailyDirty}><legend className="visually-hidden">Opportunity controls</legend><StudyPanel key={`study:${studyObjective?.id ?? "none"}:${progressEpoch}`} workspace={workspace} draftWorkspace={staleStudy} layoutDirty={worldDirty} objective={studyObjective} busy={busy}
            onDirtyChange={setStudyDirty} onMutation={(task, message) => perform(async () => { adopt(await task()); setNotice(message); })} /></fieldset>}
          {!editor && <WorldPanel workspace={workspace} busy={busy} onMutation={(task, message) => perform(async () => { adopt(await task()); setNotice(message); })} />}
          {editor && (
            <section className="editor-panel" aria-labelledby="editor-heading" ref={editorRef}>
              <div className="section-heading">
                <h2 id="editor-heading">{editor.kind === "work" ? "Edit next action and note" : `${editor.id ? "Edit" : "New"} ${editor.kind}`}</h2>
                <span className="draft-label">Unsaved draft</span>
              </div>
              {editor.kind === "objective" && <p className="muted">Project: {workspace.projects.find((item) => item.id === editor.project_id)?.title}</p>}
              {editor.kind === "work" && <p className="muted">Objective: {workspace.objectives.find((item) => item.id === editor.objective_id)?.title}</p>}
              {changedWork && <p role="alert" className="field-error">Saved work changed while you were editing. Copy any text you need before closing this draft and reviewing the current action.</p>}
              {(changedProject || changedObjective) && <p role="alert" className="field-error">The saved {editor.kind} changed while you were editing. Copy any text you need, then close this draft to review the saved version.</p>}
              <form onSubmit={(event) => void submit(event)} noValidate>
                {editor.kind === "project" && (
                  <TextField id="project-title" label="Project name" value={editor.title} limit={120}
                    error={fieldError("project-title")} onChange={(title) => updateEditor({ ...editor, title })} />
                )}
                {editor.kind === "objective" && (
                  <>
                    <TextField id="objective-title" label="Bounded objective" value={editor.title} limit={500}
                      error={fieldError("objective-title")} onChange={(title) => updateEditor({ ...editor, title })} />
                    {editor.locked ? <div className="field">
                      <p className="detail-label">Criterion</p><p className="preserve-text">{editor.criterion}</p>
                      <p className="muted">A criterion has been locked for this objective. Use Progress and evidence to prepare a new version; this editor only changes the objective title.</p>
                    </div> : <TextField id="criterion" label="Criterion: how will you recognize the outcome?"
                      value={editor.criterion} limit={2000} multiline
                      error={fieldError("criterion")} onChange={(criterion) => updateEditor({ ...editor, criterion })} />}
                  </>
                )}
                {editor.kind === "work" && (
                  <>
                    <TextField id="description" label="Next action: what will you do?"
                      value={editor.description} limit={2000} multiline
                      error={fieldError("description")} onChange={(description) => updateEditor({ ...editor, description })} />
                    <TextField id="stop-condition" label="Stop condition: where will you stop?"
                      value={editor.stop_condition} limit={2000} multiline
                      error={fieldError("stop-condition")} onChange={(stop_condition) => updateEditor({ ...editor, stop_condition })} />
                    <TextField id="note" label="Resumption note" value={editor.note} limit={8000} multiline optional
                      error={fieldError("note")} onChange={(value) => updateEditor({ ...editor, note: value })} />
                    <p className="muted">Leave the note blank to clear it when you save.</p>
                  </>
                )}
                {!preview && errorNotice}
                <div className="button-row">
                  <button type="submit" disabled={!!changedEditor}>{busy ? "Saving..." : editor.kind === "work" ? "Save next action and note" : `Save ${editor.kind}`}</button>
                  <button type="button" className="secondary" onClick={() => protectedAction(
                    "Closing the editor",
                    () => { setEditor(null); setError(null); },
                  )}>Cancel editing</button>
                </div>
              </form>
            </section>
          )}
          </div>
          {worldVisited && <div hidden={view === "work"}>
            {activeStudy && <section className="world-withheld" aria-labelledby="world-withheld-heading"><h2 id="world-withheld-heading">Strategic World is withheld during {activeStudy.phase.toUpperCase()}</h2><p>River Reach is separate from the fixed Horizon 1 presentation. Your saved province remains intact. Pause or leave the study explicitly in Work before playing.</p><button type="button" className="secondary" onClick={() => { setView("work"); queueMicrotask(() => { document.querySelectorAll<HTMLDetailsElement>(".study-panel > details, .study-settings").forEach((item) => { item.open = true; }); document.querySelector<HTMLElement>(".study-settings > summary")?.focus(); }); }}>Return to study settings</button></section>}
              {(!activeStudy || worldDirty) && <Suspense fallback={<p role="status">Opening River Reach…</p>}><RiverReach key={`world:${worldEpoch}`} workspace={workspace} active={!activeStudy && view !== "work"} chronicle={view === "chronicle"} busy={busy || !!guard || !!preview} onWorkspace={adopt} onDirtyChange={setWorldDirty} onPendingChange={setWorldBusy} onModalChange={setWorldModal} workDraftOpen={!!workDraft} onIdentityModalChange={setIdentityModal} onReturnToWork={() => setView("work")} onChronicle={() => setView("chronicle")} /></Suspense>}
          </div>}
          <footer className="records-panel">
            <div>
              <h2>Records</h2>
              <p className="muted">Export saved records or preview a file to restore. Unsaved drafts are not exported.</p>
            </div>
            <div className="button-row">
              <button type="button" className="secondary" onClick={() => void perform(async () => {
                const result = await api.exportWorkspace();
                if (result) setNotice(`Saved records exported to ${result.file_name}.`);
              })}>Export records</button>
              <button type="button" className="secondary" onClick={() => void perform(async () => {
                const result = await api.previewImport();
                if (result) setPreview(result);
              })}>Import records</button>
              <button type="button" className="text-button" onClick={reload}>Reload saved records</button>
            </div>
            <BackupPanel generation={workspace.generation} busy={busy} onPreview={() => void perform(async () => { const result = await api.previewRecovery(); if (result) setPreview(result); })} onExport={() => void perform(async () => { const result = await api.exportRecovery(); if (result) setNotice(`Recovery copy exported to ${result.file_name}.`); })} />
          </footer>
        </fieldset>
      )}
      {preview && !guard && (
        <Modal title="Review import" onCancel={() => { if (!busy) setPreview(null); }}>
          <p>File: <strong>{preview.file_name}</strong></p>
          <p>Record schema {preview.schema_version}. {preview.warning}</p>
          <table className="import-counts">
            <caption>Record counts</caption>
            <thead><tr><th scope="col">Records</th><th scope="col">Local</th><th scope="col">Incoming</th></tr></thead>
            <tbody>
              {(["projects", "objectives", "actions", "notes", "criteria", "evidence", "snapshots", "acceptances", "corrections", "grants", "ledger", "commands", "wallet_bc", "schedule_epochs", "study_manifests", "opportunities", "assignments", "outcome_events", "exposures", "burdens", "reflections", "world_commands", "world_spends", "world_buildings", "world_reserved_bc", "world_spent_bc", "world_funded_sites", "world_endings", "objective_planning", "checkpoints", "checkpoint_commands", "captures", "capture_commands", "flow_steps", "flow_references", "routine_definitions", "routine_occurrences", "stewards"] as const).map((key) => (
                <tr key={key}>
                  <th scope="row">{key === "wallet_bc" ? "Build Credits" : (key[0].toUpperCase() + key.slice(1)).replace(/_/g, " ")}</th>
                  <td>{preview.current_counts[key]}</td><td>{preview.incoming_counts[key]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p id="replacement-warning">This replaces all local records with the records in this file. <strong>Records missing from the file will be removed.</strong> A backup of changed local records is created before replacement.</p>
          {error && (
            <p role="alert" className="modal-error">
              {error.message}{error.code === "conflict" && " Cancel and preview the file again to review the latest local records."}
            </p>
          )}
          <div className="button-row">
            <button type="button" className="secondary" disabled={busy} aria-describedby="replacement-warning" onClick={() => setPreview(null)}>Cancel import</button>
            <button type="button" disabled={busy} aria-describedby="replacement-warning" onClick={restore}>{busy ? "Restoring..." : "Replace local records"}</button>
          </div>
        </Modal>
      )}
      {guard && (
        <Modal title={guard.drafts.length > 1 ? "Keep your unsaved drafts?" : "Keep your unsaved draft?"} onCancel={() => { guard.onKeep?.(); setGuard(null); }}>
          <p>{guard.description} will discard {guard.drafts.length > 1 ? "both unsaved drafts" : "this unsaved draft"}.</p>
          <ul className="draft-list">{guard.drafts.map(name => <li key={name}>{name}</li>)}</ul>
          <div className="button-row">
            <button type="button" onClick={() => { guard.onKeep?.(); setGuard(null); }}>Keep editing</button>
            <button type="button" className="secondary" onClick={() => {
              const task = guard.action;
              setGuard(null);
              task();
            }}>{guard.drafts.length > 1 ? "Discard drafts and continue" : "Discard draft and continue"}</button>
          </div>
        </Modal>
      )}
    </main>
    {flow && workspace && <FlowDialog {...flow} workspace={workspace} busy={busy} run={perform} onWorkspace={adopt} onClose={() => setFlow(null)} />}
    {reviewLauncher && workspace && <WeeklyReviewDialog launcher={reviewLauncher} workspace={workspace}
      onClose={() => setReviewLauncher(null)} />}
    {routineLauncher && workspace && <RoutineDialog launcher={routineLauncher} workspace={workspace} busy={busy}
      run={perform} onWorkspace={adopt} onClose={() => setRoutineLauncher(null)} />}
    {contextLauncher && workspace && <ContextDialog launcher={contextLauncher} workspace={workspace} busy={busy}
      run={perform} onWorkspace={adopt} onClose={() => setContextLauncher(null)} />}
    {inbox && workspace && <CaptureDialog {...inbox} workspace={workspace} busy={busy} run={perform} onWorkspace={adopt}
      onClose={() => setInbox(null)}
      onSaved={() => { setInbox(null); setNotice("Capture saved on this device."); }}
      onNewProject={() => { setInbox(null); editProject(); }}
      onFocus={(id) => { setInbox(null); changeSelection(id); }} />}
    </>
  );
}

export default App;
