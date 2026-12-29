# ADR-0012 — Commonwealth identity and discoveries

**Status** Accepted for [Stage 4.8](../specs/STAGE_4_8.md)

## Context

River Reach already records permanent construction capacity, interchangeable layouts and a single preserved ending. A player can have all three before this upgrade. Work already issues Build Credits from accepted progress, including when its fictional presentation is hidden. Personalizing the settlement must leave these histories authoritative.

## Decision

Store one optional steward at workspace scope. This allows customization before chapter entry. Viewing the defaults requires no insertion. A user can save blank labels, change every appearance choice or return to the default style without losing the steward's identity. Rust owns the record, generation check, active-study gate, validation and transaction. Include this record in the existing private backups and replace-all format. See the [contract](../../contracts/README.md).

Compute discoveries on demand from the validated chapter. A funded-site threshold has a stable key made from the chapter UUID and object key. The final keepsake uses the original ending UUID and route. The same ending supplies the journal and Chronicle views. That lets established settlements see their history immediately. Reconfiguration and undo only change the layout. Restoring an earlier chapter shows the keepsakes supported by that point in its history. No unlock table, claim action or award replay is necessary.

For optional Work feedback, use the successful acceptance response and its workspace generation. Look up the current acceptance, reward slot, grant and ledger entry. A corrected acceptance keeps its current status. An exact retry can confirm earlier issuance once. Reacceptance can retain the earlier grant. Neither case announces a fresh change in affordability. A new generation invalidates the receipt. Leave strategic mutations to the existing World commands.

For `river-reach-v1`, let **F** be funded sites, **O** occupied parcels, **Q** queued parcels, **R** credits reserved for the one blueprint and **I** total ledger issuance. A free funded site can be reused.

- Additional site cost is `4 × max(0, O + Q − F)`.
- Outstanding cost subtracts **R** from additional site cost.
- Available credits are `I − 4 × F − R`.

A blueprint with no outstanding cost is fully funded. Otherwise compare outstanding cost with available credits. Say “now affordable” only if subtracting the newly issued amount would have left a shortfall. Compare values within the same committed workspace. No queue means no building claim. The renderer can explain a cost but only Rust can authorize spending.

## Consequences

The optional label and appearance are private user data. Saving them requires a migration and a newer export. Current-format replacement may remove the steward after backup and confirmation. Older formats cannot erase it. The inhabitants and discoveries stay local, require no extra writes and add no work obligations. The fixed restoration scene, study protocol, evidence authority and `bc-v1` allocation rules stay unchanged. This design makes no claim about productivity or personal abilities.
