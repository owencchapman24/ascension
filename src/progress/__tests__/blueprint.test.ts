import { describe, expect, it } from "vitest";
import { fundedWorld, queuedWorld, world } from "../../world/__tests__/fixtures";
import type { WorldChapter } from "../../world/types";
import { blueprintCost, blueprintFeedback } from "../blueprint";

const foundry: WorldChapter = {
  ...queuedWorld.chapter!,
  queue: { ...queuedWorld.chapter!.queue!, building_type: "foundry", parcels: ["a1", "b1"] },
};

describe("Committed blueprint feedback", () => {
  it("counts reserved funds exactly once and distinguishes a new threshold from an existing one", () => {
    expect(blueprintCost(foundry)).toBe(8);
    expect(blueprintFeedback(foundry, 7, 3)).toBe("Your queued Foundry needs 1 more BC.");
    expect(blueprintFeedback(foundry, 8, 4)).toBe("Your queued Foundry is now affordable.");
    expect(blueprintFeedback(foundry, 8, 0)).toBe("Your queued Foundry is affordable.");
    expect(blueprintFeedback(foundry, 12, 4)).toBe("Your queued Foundry is affordable.");
    expect(blueprintFeedback(queuedWorld.chapter, 4, 0)).toBe("Your queued Survey Lodge is fully funded.");
  });

  it("deducts existing investment and reuses unoccupied capacity", () => {
    const occupied = { ...foundry, funded_site_count: 1, layout: [{ ...fundedWorld.chapter!.layout[0], parcels: ["a2" as const] }] };
    expect(blueprintCost(occupied)).toBe(8);
    expect(blueprintFeedback(occupied, 8, 4)).toBe("Your queued Foundry needs 4 more BC.");
    expect(blueprintFeedback(occupied, 12, 4)).toBe("Your queued Foundry is now affordable.");
    const vacant = { ...occupied, layout: [], queue: { ...foundry.queue!, reserved_bc: 0 } };
    expect(blueprintCost(vacant)).toBe(4);
    expect(blueprintFeedback(vacant, 8, 4)).toBe("Your queued Foundry is now affordable.");
    expect(blueprintFeedback({ ...vacant, funded_site_count: 2 }, 8, 0)).toBe("Your queued Foundry is fully funded.");
  });

  it("requires a saved blueprint from the supported chapter version", () => {
    expect(blueprintFeedback(null, 4, 4)).toBeNull();
    expect(blueprintFeedback(world.chapter, 4, 4)).toBeNull();
    expect(blueprintFeedback({ ...foundry, content_version: "future" }, 8, 4)).toBeNull();
  });
});
