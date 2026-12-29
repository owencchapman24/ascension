import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Modal from "../Modal";
import type { CommandError, Workspace } from "../platform/client";
import type { ChapterEnding, WorldChapter } from "./types";
import { ObjectArt, Portrait } from "./JournalArt";
import { discoveries, endingDiscovery, greetings, inhabitants, type Discovery } from "./discoveries";
import StewardEditor, { initialStyle, Insignia } from "./StewardEditor";
import "./Settlement.css";

function Entry({ entry, ending }: { entry: Discovery; ending?: ChapterEnding | null }) {
  return <article className="rr-keepsake" data-discovery-id={entry.id} data-route={ending?.route}>
    <ObjectArt object={entry.object} />
    <div>
      <span className="rr-kicker">{inhabitants[entry.writer].name} · {entry.occasion}</span>
      <h4>{entry.name}</h4>
      <p>{entry.note}</p>
    </div>
  </article>;
}

export function ChronicleKeepsake({ ending }: { ending: ChapterEnding }) {
  return <section className="rr-memento" aria-label="Commemorative keepsake">
    <Entry entry={endingDiscovery(ending)} ending={ending} />
  </section>;
}

interface Props {
  workspace: Workspace;
  chapter: WorldChapter | null;
  disabled: boolean;
  workDraftOpen?: boolean;
  onWorkspace: (workspace: Workspace) => void;
  onPendingChange: (pending: boolean) => void;
  onModalChange?: (open: boolean) => void;
  onStudy: (error: CommandError) => void;
  onSaved: () => void;
}

export default function Settlement({ workspace, chapter, disabled, workDraftOpen, onWorkspace, onPendingChange, onModalChange, onStudy, onSaved }: Props) {
  const [dialog, setDialog] = useState<{ view: "editor" | "journal"; launcher: HTMLButtonElement } | null>(null);
  const style = workspace.identity.steward ?? initialStyle;
  const entries = discoveries(chapter);
  const words = greetings(chapter);
  useEffect(() => {
    if (!dialog) return;
    onModalChange?.(true);
    return () => onModalChange?.(false);
  }, [dialog, onModalChange]);

  function close(saved = false) {
    // Restore interaction with the launcher before Modal returns focus.
    onModalChange?.(false);
    setDialog(null);
    if (saved) onSaved();
  }

  return <div className="rr-identity" data-emblem={style.emblem} data-crest={style.crest} data-palette={style.palette}>
    <Insignia style={style} />
    <div className="button-row">
      <button type="button" className="secondary" aria-haspopup="dialog" disabled={disabled}
        onClick={e => setDialog({ view: "editor", launcher: e.currentTarget })}>Edit steward</button>
      <button type="button" aria-haspopup="dialog" disabled={disabled}
        onClick={e => setDialog({ view: "journal", launcher: e.currentTarget })}>Settlement journal</button>
    </div>
    {dialog && createPortal(<div className="rr-overlay">
      {dialog.view === "editor"
        ? <StewardEditor launcher={dialog.launcher} workDraftOpen={workDraftOpen} workspace={workspace} onWorkspace={onWorkspace}
            onPendingChange={onPendingChange} onStudy={onStudy}
            onClose={close} />
        : <Modal title="Settlement journal" launcher={dialog.launcher} onCancel={() => close()}>
          <div className="rr-journal">
            <button type="button" className="secondary small rr-close" onClick={() => close()}>Close journal</button>
            <div className="rr-voices">{(["nera", "bram"] as const).map(person =>
              <article key={person} data-inhabitant={person}>
                <Portrait cartographer={person === "nera"} />
                <div><span className="rr-kicker">{inhabitants[person].trade}</span><h3>{inhabitants[person].name}</h3></div>
                <p>“{words[person]}”</p>
              </article>)}
            </div>
            <h3>Discoveries</h3>
            <p className="rr-aside">{entries.length
              ? "These keepsakes stay with the Reach when the layout changes."
              : "The first keepsake appears when construction funds a site."}</p>
            {entries.map(entry => <Entry key={entry.id} entry={entry}
              ending={entry.object === chapter?.completion?.route ? chapter.completion : null} />)}
            {!!entries.length && <button type="button" className="secondary small" onClick={() => close()}>Back to River Reach</button>}
          </div>
        </Modal>}
    </div>, document.body)}
  </div>;
}
