import type { Rune, View } from "./engine";

export type MatchStats = Record<
  | "wellMana"
  | "spells"
  | "responses"
  | "summons"
  | "heroAttacks"
  | "unitKills"
  | "distantHits"
  | "buildings",
  number
>;

export const goals = [
  {
    text: "Collect 3 bonus Mana from Wells",
    met: (s: MatchStats) => s.wellMana >= 3,
  },
  { text: "Resolve 3 Spells", met: (s: MatchStats) => s.spells >= 3 },
  { text: "Resolve 2 responses", met: (s: MatchStats) => s.responses >= 2 },
  { text: "Summon 4 Units", met: (s: MatchStats) => s.summons >= 4 },
  {
    text: "Land a Hero attack and resolve a Spell",
    met: (s: MatchStats) => s.heroAttacks > 0 && s.spells > 0,
  },
  {
    text: "Defeat a Unit with your Hero’s attack",
    met: (s: MatchStats) => s.unitKills > 0,
  },
  {
    text: "Land 2 Hero attacks from 2 Hexes away",
    met: (s: MatchStats) => s.distantHits >= 2,
  },
  { text: "Place 2 Buildings", met: (s: MatchStats) => s.buildings >= 2 },
];
export type Award = { id: string; hero: number; won: boolean; goal: boolean };
export type Profile = { version: 1; name: string; results: Award[] };
export function emptyProfile(): Profile {
  return { version: 1, name: "Traveler", results: [] };
}
export const profileKey = "arcania.profile.v1";

export function parseProfile(text: string): Profile {
  const p = JSON.parse(text);
  const seen = new Set<string>();
  if (
    p?.version !== 1 ||
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 24 ||
    !Array.isArray(p.results)
  )
    throw new Error("Unrecognized profile");
  const results = p.results.map((r: Award) => {
    if (
      typeof r?.id !== "string" ||
      !/^[0-9a-f]{32}$/.test(r.id) ||
      seen.has(r.id) ||
      !Number.isInteger(r.hero) ||
      !goals[r.hero] ||
      typeof r.won !== "boolean" ||
      typeof r.goal !== "boolean"
    )
      throw new Error("Invalid match record");
    seen.add(r.id);
    return { id: r.id, hero: r.hero, won: r.won, goal: r.goal };
  });
  return { version: 1, name: p.name, results };
}
export function completion(
  view: Pick<View, "solo" | "watch" | "winner" | "id" | "stats"> & {
    seats: { hero: number }[];
  },
): Award | undefined {
  if (
    !view.solo ||
    view.watch ||
    !view.id ||
    !/^[0-9a-f]{32}$/.test(view.id) ||
    view.winner === null
  )
    return;
  const hero = view.seats[0].hero;
  return {
    id: view.id,
    hero,
    won: view.winner === 0,
    goal: goals[hero].met(view.stats),
  };
}
export function mergeResults(profile: Profile, incoming: Award[]): Profile {
  const ids = new Set(profile.results.map((r) => r.id));
  const fresh = incoming.filter((r) => {
    if (ids.has(r.id)) return false;
    ids.add(r.id);
    return true;
  });
  return fresh.length
    ? { ...profile, results: [...profile.results, ...fresh] }
    : profile;
}

export const accountXP = (r: Award) => 100 + (r.won ? 50 : 0);
export const masteryXP = (r: Award) => 100 + (r.goal ? 50 : 0);
export function progress(p: Profile, hero?: number) {
  const results =
    hero === undefined ? p.results : p.results.filter((r) => r.hero === hero);
  const xp = results.reduce(
    (n, r) => n + (hero === undefined ? accountXP(r) : masteryXP(r)),
    0,
  );
  let level = 1;
  let into = xp;
  while (into >= 100 * level) {
    into -= 100 * level;
    level++;
  }
  return {
    xp,
    level,
    into,
    required: 100 * level,
    games: results.length,
    wins: results.filter((r) => r.won).length,
    goals: results.filter((r) => r.goal).length,
  };
}

export function requirement(p: Profile, hero: number, id: string) {
  const mastery = progress(p, hero);
  switch (id) {
    case "Reserve":
      return "";
    case "Stride":
      return progress(p).level >= 2 ? "" : "Profile level 2";
    case "Ambush":
      return progress(p).level >= 3 ? "" : "Profile level 3";
    case "Undercurrent":
      return progress(p).level >= 4 ? "" : "Profile level 4";
    case "Surge":
      return mastery.level >= 2 ? "" : "Mastery 2";
    case "Breakthrough":
      return mastery.goals ? "" : "Hero goal";
    default:
      return "Unavailable";
  }
}
export function runeText(r: Rune) {
  return (
    r.resource +
    " · T" +
    r.firstTurn +
    " " +
    (r.delta > 0 ? "+1" : "−1") +
    " · T" +
    (r.firstTurn + 1) +
    " " +
    (r.delta > 0 ? "−1" : "+1")
  );
}

export function profileStore(storage?: Pick<Storage, "getItem" | "setItem">) {
  let memory = emptyProfile();
  return (results: Award[] = [], name?: string) => {
    const saved = storage?.getItem(profileKey);
    const current = saved == null ? memory : parseProfile(saved);
    let next = mergeResults(current, results);
    if (name && name !== current.name) next = { ...next, name };
    if (next !== current) storage?.setItem(profileKey, JSON.stringify(next));
    memory = next;
    return memory;
  };
}
