import type { SettlementResult, Workspace } from "../platform/client";
import { blueprintFeedback } from "./blueprint";

export interface Receipt {
  generation: string;
  result: SettlementResult;
  retry: boolean;
}

interface Props {
  workspace: Workspace;
  receipt: Receipt;
  showRewards: boolean;
  onContinue: () => void;
  onVisit: () => void;
}

function credits(amount: number) {
  return amount === 1 ? "1 Build Credit" : amount + " Build Credits";
}

export default function AcceptanceFeedback({ workspace, receipt, showRewards, onContinue, onVisit }: Props) {
  const { result, retry } = receipt;
  const { progress, study } = workspace;
  // An exact retry returns the original result alongside today's records.
  // Never announce an old grant as new, or a corrected claim as accepted.
  if (workspace.generation !== receipt.generation) return null;
  const saved = progress.acceptances.find((row) => row.id === result.acceptance_id);
  if (saved?.status !== "accepted") {
    const status = saved?.status === "retracted" ? "Its acceptance is now retracted. The correction remains in effect."
      : saved?.status === "historical" ? "Its historical accomplishment is now reopened. The correction remains in effect."
        : "Review the saved accomplishment history for its current status.";
    return <p role="status" className="notice">The original request was already recorded. {status}</p>;
  }
  const plain = <p role="status" className="acceptance-feedback notice">Progress accepted and saved on this device.</p>;
  if (!showRewards || study.manifests.some((item) => item.status === "active")) return plain;

  const grant = progress.grants.find((row) => row.id === result.grant_id && row.reward_slot_id === saved.reward_slot_id);
  const entry = progress.ledger.find((row) => row.grant_id === grant?.id);
  if (!grant || !entry || entry.amount_bc !== grant.amount_bc) return plain;
  const retained = result.retained_reward && result.issued_bc === 0;
  if (!retained && (grant.acceptance_id !== saved.id || result.issued_bc !== entry.amount_bc)) return plain;
  const total = progress.ledger.reduce((sum, row) => sum + row.amount_bc, 0);
  if (total !== progress.wallet_bc) return plain;
  const funding = blueprintFeedback(workspace.world.chapter, total, retry ? 0 : result.issued_bc);
  const amount = credits(entry.amount_bc);
  return <div className="acceptance-feedback acceptance-receipt">
    <div role="status" aria-atomic="true">
      <strong>Progress accepted</strong>
      <p>{retained ? amount + " retained from the earlier acceptance. No new credits issued."
        : amount + (retry ? " issued once for this accomplishment." : " issued.")} {funding}</p>
    </div>
    <div className="button-row">
      <button type="button" className="small" onClick={onContinue}>Continue working</button>
      <button type="button" className="small secondary" onClick={onVisit}>Visit the Commonwealth</button>
    </div>
  </div>;
}
