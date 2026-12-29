import type { BuildingType, WorldChapter } from "../world/types";

const names: Record<BuildingType, string> = {
  foundry: "Foundry", grand_archive: "Grand Archive", embassy: "Embassy",
  survey_lodge: "Survey Lodge", observatory: "Observatory", caravan_house: "Caravan House",
};

// Display only. River Reach v1 charges four BC per additional site. The
// validated queue already contains the footprint. Rust owns settlement.
export function blueprintCost(chapter: WorldChapter) {
  if (!chapter.queue) return 0;
  const occupied = chapter.layout.reduce((sites, building) => sites + building.parcels.length, 0);
  return 4 * Math.max(0, occupied + chapter.queue.parcels.length - chapter.funded_site_count);
}

export function blueprintFeedback(chapter: WorldChapter | null, issuedTotal: number, newCredits: number) {
  if (!chapter?.queue || chapter.completion || chapter.content_version !== "river-reach-v1") return null;
  const { reserved_bc, building_type } = chapter.queue;
  // A reservation is still part of this blueprint's funding. Deduct it
  // from both the outstanding cost and the spendable balance.
  const remaining = blueprintCost(chapter) - reserved_bc;
  const available = issuedTotal - 4 * chapter.funded_site_count - reserved_bc;
  const short = remaining - available;
  const subject = "Your queued " + names[building_type];
  if (remaining === 0) return subject + " is fully funded.";
  if (short > 0) return subject + " needs " + short + " more BC.";
  return subject + (available - newCredits < remaining ? " is now affordable." : " is affordable.");
}
