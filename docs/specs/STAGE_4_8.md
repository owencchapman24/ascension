# Stage 4.8 — Commonwealth Identity

Base this work on the Stage 4.7 merge at `b0eb83f`. Keep the six-site River Reach chapter, the one saved next action and all existing progress and study rules. Give an existing settlement a sense of place and make the connection between accepted work and a queued building easier to read.

## What the player sees

1. Open **World** at any time outside an active study. **Edit steward** works before entry. Preview an optional name, title, animal emblem, crest and color scheme. Only **Save steward** commits changes. **Use defaults** edits the preview. Confirm before discarding a changed draft. Keep keyboard focus in the dialog and return it on close.
2. Open **Settlement journal** to meet cartographer Nera Vale and ferryman Bram Reed. Each has a greeting before construction, during construction and for each original ending. The journal includes illustrated entries for milestones already reached.
3. Look for the original ending's keepsake in **Chronicle** as well. Exploring the sandbox preserves that ending and its entry.
4. In **Work → Progress and evidence**, opt into **Show fictional rewards**. After a confirmed acceptance, see how many credits were issued or retained. A pending building can be fully funded, affordable, newly affordable or short by a stated amount. **Continue working** returns focus to Work. **Visit the Commonwealth** opens World. Neither button reserves credits or starts construction. With rewards hidden, acceptance still works and confirms the factual result.

## Discovery rules

| Saved condition | Keepsake | Writer |
| --- | --- | --- |
| At least one funded site | The tide stick | Bram |
| At least three funded sites | A chart of shortcuts | Nera |
| Six funded sites | Last ferry light | Bram |
| Original Stone Causeway ending | The mason’s seal | Nera |
| Original River Compact ending | The speaking ring | Bram |
| Original Beacon Mesh ending | Banner of the beacons | Nera |

Only one original ending is possible. The journal has at most four entries. A reservation, preview, chosen route or uncommitted layout creates none. Existing chapters qualify immediately. [ADR-0012](../decisions/ADR-0012-commonwealth-identity.md) describes stable keys, retries and funding calculations.

## Boundaries

- Personalization is optional and free. Keep names and titles private. Use original local artwork, no uploads, account, network, time pressure, absence penalty or additional currency.
- Saving a steward leaves Work, Project Flow, routines, checkpoints, study data, evidence, ledger, construction and ending history unchanged. Preserve unsaved Work drafts across navigation. Require refresh after a conflict or uncertain write.
- Withhold strategic views and extra acceptance feedback during active E00 or E01. Reject steward writes in Rust. Preserve both the ordinary numeric presentation and fixed Horizon 1 instrument.
- Keep `bc-v1` authoritative. No extra issuance follows corrections, replay, opening the journal, loading a backup or exploring another ending. Never show a grant based on an unconfirmed write.
- Upgrade database v9 to v10 with a verified backup. A complete v9 JSON file includes the optional steward. Older files cannot erase it. Retain previous recovery points and enforce existing limits. See the [contract](../../contracts/README.md).

## Verification

Exercise keyboard and narrow layouts, focus restoration, conflict handling, active studies, all three endings, reusable capacity, partial reservations and exact retries. Check restart, migration, malformed imports, rollback, complete replacement and recovery in isolated Windows profiles with synthetic records. Keep normal installation, real studies and publication outside this stage. Record the results in the [verification notes](../implementation/STAGE_4_8_VERIFICATION.md).
