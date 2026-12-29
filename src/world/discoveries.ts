import type { ChapterEnding, Route, WorldChapter } from "./types";

type Keeper = "nera" | "bram";
export type Keepsake = "ruler" | "chart" | "lamp" | Route;
export interface Discovery {
  id: string;
  object: Keepsake;
  name: string;
  note: string;
  writer: Keeper;
  occasion: string;
}

export const inhabitants = {
  nera: { name: "Nera Vale", trade: "Cartographer" },
  bram: { name: "Bram Reed", trade: "Ferryman" },
};

const milestones = [
  {
    sites: 1, object: "ruler", name: "The tide stick", writer: "bram",
    note: "I cut the first notch on this bit of willow the day the builders came. The river rose two more by supper.",
  },
  {
    sites: 3, object: "chart", name: "A chart of shortcuts", writer: "nera",
    note: "Bram gave me the children’s map. Their dotted line through the reeds saves twelve minutes on foot, provided you can jump.",
  },
  {
    sites: 6, object: "lamp", name: "Last ferry light", writer: "bram",
    note: "Six lights on the terrace tonight. I hung a seventh on the ferry so the folks up there could count me in.",
  },
] as const;

const mementos = {
  stone_causeway: {
    name: "The mason’s seal", writer: "nera",
    note: "A mason pressed this little arch into the wax on my new map. The ink was still wet when the first cart crossed.",
  },
  river_compact: {
    name: "The speaking ring", writer: "bram",
    note: "At the first assembly we passed this ring from hand to hand. When it got back to me, the two banks had agreed on a name for the ferry.",
  },
  beacon_mesh: {
    name: "Banner of the beacons", writer: "nera",
    note: "Each gold stitch marks a flash I saw from the hill. We hung the banner on Bram’s boat. He says the river deserves a constellation too.",
  },
} as const;

export function endingDiscovery(ending: ChapterEnding): Discovery {
  return { id: ending.id + "/" + ending.route, object: ending.route, ...mementos[ending.route], occasion: "Original ending" };
}

// Derive each keepsake once from permanent capacity or the original ending.
// A preview, reservation, chosen route or sandbox layout cannot change the list.
export function discoveries(chapter: WorldChapter | null): Discovery[] {
  if (!chapter) return [];
  const entries: Discovery[] = [];
  for (const { sites, object, ...story } of milestones) {
    if (chapter.funded_site_count >= sites) entries.unshift({
      ...story, object, id: chapter.id + "/" + object,
      occasion: sites === 1 ? "First funded site" : sites + " funded sites",
    });
  }
  if (chapter.completion) entries.unshift(endingDiscovery(chapter.completion));
  return entries;
}

export function greetings(chapter: WorldChapter | null): Record<Keeper, string> {
  if (chapter?.completion) {
    switch (chapter.completion.route) {
      case "stone_causeway":
        return { nera: "I can draw the road in one stroke now.", bram: "The arches sing when I row beneath them." };
      case "river_compact":
        return { nera: "Both banks asked for a copy of the same map.", bram: "Everybody voted. Even the quiet ones." };
      case "beacon_mesh":
        return { nera: "Have you seen the lights from the hill?", bram: "At dusk I steer by their reflections." };
    }
  }
  if (chapter?.funded_site_count) {
    return { nera: "The terrace changes faster than my ink dries.", bram: "I carry folk upriver and their stories back." };
  }
  return { nera: "I’ve left room for a crossing on this map.", bram: "Mind the last plank. It belongs to a heron." };
}
