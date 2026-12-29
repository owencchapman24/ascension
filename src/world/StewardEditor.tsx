import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "../platform/client";
import Modal from "../Modal";
import { colors, Crest, Emblem } from "./Heraldry";

export const initialStyle: api.StewardStyle = { name: "", title: "", emblem: "heron", crest: "beacon", palette: "tide" };

export function Insignia({ style }: { style: api.StewardStyle }) {
  return <div className="rr-insignia">
    <Emblem {...style} />
    <div>
      <strong dir="auto">{style.name.trim() || "River Reach"}</strong>
      <span dir="auto">{style.title.trim() || "Steward of the Reach"}</span>
      <span className="visually-hidden">{style.emblem} emblem, {style.crest} crest, {style.palette} colors</span>
    </div>
    <Crest {...style} />
  </div>;
}

const choices = {
  emblem: { legend: "Steward emblem", options: ["heron", "fox", "owl"] },
  crest: { legend: "Settlement crest", options: ["beacon", "bridge", "star"] },
  palette: { legend: "Colors", options: ["tide", "clay", "pine"] },
} as const;

function fields({ name, title, emblem, crest, palette }: api.StewardStyle) {
  return { name, title, emblem, crest, palette };
}

function invalid(value: string) {
  return [...value].length > 48 || /[\p{Cc}\u2028\u2029\uD800-\uDFFF]/u.test(value);
}

interface Props {
  launcher: HTMLElement;
  workspace: api.Workspace;
  workDraftOpen?: boolean;
  onWorkspace: (value: api.Workspace) => void;
  onClose: (saved: boolean) => void;
  onPendingChange: (pending: boolean) => void;
  onStudy: (error: api.CommandError) => void;
}

export default function StewardEditor({ launcher, workspace, workDraftOpen, onWorkspace, onClose, onPendingChange, onStudy }: Props) {
  const [original] = useState(workspace.identity.steward);
  const [draft, setDraft] = useState(() => fields(original ?? initialStyle));
  const [generation, setGeneration] = useState(workspace.generation);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [discard, setDiscard] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const refocus = useRef(false);
  const saved = workspace.identity.steward;
  const changed = JSON.stringify(original) !== JSON.stringify(saved);
  const dirty = JSON.stringify(draft) !== JSON.stringify(fields(original ?? initialStyle));
  const stale = uncertain || generation !== workspace.generation;
  const alreadySaved = saved && JSON.stringify(draft) === JSON.stringify(fields(saved));

  useEffect(() => {
    if (!dirty && !pending) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty, pending]);

  useEffect(() => {
    if (!pending && refocus.current) {
      refocus.current = false;
      (document.getElementById("steward-refresh") ?? document.getElementById("steward-name"))?.focus();
    }
  });

  function cancel() {
    if (locked.current) return;
    if (dirty && !alreadySaved) setDiscard(true);
    else onClose(false);
  }

  function update(next: Partial<api.StewardStyle>) {
    setDraft(previous => ({ ...previous, ...next }));
    setNotice(""); setError("");
  }

  async function request(refresh: boolean) {
    if (locked.current) return;
    // A refresh can change focus and unmount a hidden Work editor.
    if (refresh && workDraftOpen) return;
    locked.current = true; setPending(true); onPendingChange(true);
    setError(""); setNotice("");
    try {
      const next = refresh ? await api.loadWorkspace() : await api.saveSteward({ expected_generation: generation, ...draft });
      onWorkspace(next);
      if (!refresh) { onClose(true); return; }
      setGeneration(next.generation); setUncertain(false);
      setNotice("Saved records refreshed. Review your draft before saving.");
    } catch (cause) {
      const failure = api.normalizeError(cause);
      if (failure.code === "study_active") { onStudy(failure); return; }
      setError(failure.message);
      if (failure.code === "conflict" || failure.code === "connection_error") setUncertain(true);
    } finally {
      locked.current = false; setPending(false); onPendingChange(false); refocus.current = true;
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (changed || stale || locked.current) return;
    if (invalid(draft.name) || invalid(draft.title)) {
      setError("Use up to 48 characters on one line for each field, without control characters.");
      document.getElementById(invalid(draft.name) ? "steward-name" : "steward-title")?.focus();
      return;
    }
    void request(false);
  }

  if (discard) return <Modal title="Discard steward changes?" launcher={launcher} onCancel={() => setDiscard(false)}>
    <p>Your saved steward and settlement crest will stay as they are.</p>
    <div className="button-row">
      <button type="button" onClick={() => setDiscard(false)}>Keep editing</button>
      <button type="button" className="secondary" onClick={() => onClose(false)}>Discard draft</button>
    </div>
  </Modal>;

  return <Modal title="Edit steward" launcher={launcher} onCancel={cancel}>
    <form className="rr-style" noValidate onSubmit={submit}>
      <fieldset className="optional-controls" disabled={pending}>
        <legend className="visually-hidden">Steward and settlement</legend>
        <Insignia style={draft} />
        <p className="rr-aside">Personalization is free. Both fields are optional.</p>
        <div className="rr-labels">
          {(["name", "title"] as const).map(key => <div key={key}>
            <label htmlFor={"steward-" + key}>{key === "name" ? "Steward name" : "Title"}
              <small aria-hidden="true">{[...draft[key]].length} / 48</small>
            </label>
            <input id={"steward-" + key} data-initial-focus={key === "name" || undefined}
              placeholder={key === "name" ? "River Reach" : "Steward of the Reach"} autoComplete="off"
              value={draft[key]} aria-invalid={invalid(draft[key])} onChange={e => update({ [key]: e.target.value })} />
          </div>)}
        </div>
        {(["emblem", "crest", "palette"] as const).map(key => <fieldset className="optional-controls rr-options" key={key}>
          <legend>{choices[key].legend}</legend>
          <div>{choices[key].options.map(option => {
            const id = "steward-" + key + "-" + option;
            return <label key={option} htmlFor={id}>
              <input type="radio" name={key} value={option} id={id} checked={draft[key] === option}
                onChange={() => update({ [key]: option })} />
              {option === "heron" || option === "fox" || option === "owl"
                ? <Emblem emblem={option} palette={draft.palette} />
                : option === "beacon" || option === "bridge" || option === "star"
                ? <Crest crest={option} palette={draft.palette} />
                : <span aria-hidden="true" className="rr-swatch">{Object.values(colors[option]).map(color =>
                  <i key={color} style={{ backgroundColor: color }} />)}</span>}
              {option[0].toUpperCase() + option.slice(1)}
            </label>;
          })}</div>
        </fieldset>)}
        {error && <p role="alert" className="field-error">{error}</p>}
        {changed ? alreadySaved ? <p role="status">This steward is already saved.</p>
          : <p role="alert" className="field-error">The saved steward changed. Copy anything you need, then cancel to review it.</p>
          : stale && workDraftOpen ? <p role="status">A draft is open in Work. Copy any steward changes you want to keep, then cancel and return to Work to review your draft before reloading.</p>
          : stale ? <p role="status">Refresh saved records before continuing. Your draft stays open.</p>
          : notice && <p role="status">{notice}</p>}
        <div className="button-row">
          <button type="submit" disabled={stale || changed}>Save steward</button>
          {stale && !changed && !workDraftOpen && <button type="button" id="steward-refresh" className="secondary" onClick={() => void request(true)}>Refresh and keep draft</button>}
          <button type="button" className="secondary" onClick={cancel}>Cancel</button>
          <button type="button" className="text-button" onClick={() => update(initialStyle)}>Use defaults</button>
        </div>
      </fieldset>
    </form>
  </Modal>;
}
