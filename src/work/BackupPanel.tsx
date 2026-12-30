import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../platform/client";

export default function BackupPanel({ generation, busy, onPreview, onExport }: { generation: string; busy: boolean; onPreview: () => void; onExport: () => void }) {
  const [status, setStatus] = useState<api.BackupStatus | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const check = useCallback(async function read(retry = false) {
    const current = ++request.current;
    window.clearTimeout(timer.current);
    if (retry) { setStatus(null); setError(""); }
    try {
      const next = await (retry ? api.retryBackup() : api.backupStatus());
      if (request.current !== current) return;
      setStatus(next);
      setError("");
      if (next.state === "checking" || next.state === "running") {
        timer.current = window.setTimeout(() => void read(), 1500);
      }
    } catch {
      if (request.current !== current) return;
      setStatus(null);
      setError("Could not verify the current recovery status. Choose Check recovery now to try again.");
    }
  }, []);
  useEffect(() => {
    void check();
    return () => { request.current++; window.clearTimeout(timer.current); };
  }, [generation, check]);
  const checking = (!status && !error) || status?.state === "checking" || status?.state === "running";
  return <section className="backup-panel" aria-label="Local recovery status"><h3>Local recovery</h3>
    {!error && <p role="status">{checking ? "Checking local recovery in the background…" : status?.state === "ready" ? `Latest automatic recovery copy: ${status.latest_successful_day ?? "available"}.` : status?.state === "warning" ? "Automatic recovery needs attention. Your saved work remains available." : "Automatic recovery will run after saved work."}</p>}
    {(error || status?.warning) && <p role="alert" className="field-error">{error || status?.warning}</p>}
    {!checking && status?.latest_successful_day && <p className="muted">Verified recovery copies: {status.snapshot_count}. Latest verified date: {status.latest_successful_day}.</p>}
    <p id="recovery-scope" className="muted">A daily recovery copy may omit later edits from the same day. For your latest saved work, use <strong>Export records</strong> and keep a private copy off this device.</p>
    <div className="button-row">
      <button type="button" className="secondary small" disabled={busy || checking} onClick={() => void check(true)}>Check recovery now</button>
      <button type="button" className="secondary small" disabled={busy} aria-describedby="recovery-scope" onClick={onPreview}>Preview recovery</button>
      <button type="button" className="secondary small" disabled={busy} aria-describedby="recovery-scope" onClick={onExport}>Export recovery copy</button>
    </div>
  </section>;
}
