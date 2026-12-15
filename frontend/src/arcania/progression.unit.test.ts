import { describe, expect, it } from "vitest";
import {
  completion,
  emptyProfile,
  goals,
  mergeResults,
  parseProfile,
  profileStore,
  progress,
  requirement,
  type MatchStats,
} from "./progression";
const result = { id: "a".repeat(32), hero: 6, won: false, goal: true };
const empty: MatchStats = {
  wellMana: 0,
  spells: 0,
  responses: 0,
  summons: 0,
  heroAttacks: 0,
  unitKills: 0,
  distantHits: 0,
  buildings: 0,
};
describe("Local progression", () => {
  it("rewards goals independently of victories and scopes unlocks to their track", () => {
    const p = mergeResults(emptyProfile(), [result, result]);
    expect(progress(p)).toMatchObject({ xp: 100, level: 2, games: 1, wins: 0 });
    expect(progress(p, 6)).toMatchObject({
      xp: 150,
      level: 2,
      into: 50,
      required: 200,
    });
    expect(requirement(p, 1, "Stride")).toBe("");
    expect(requirement(p, 1, "Surge")).toBe("Mastery 2");
    expect(requirement(p, 6, "Breakthrough")).toBe("");
    expect(requirement(p, 1, "Breakthrough")).toBe("Hero goal");
    const wins = mergeResults(
      p,
      ["b", "c"].map((s) => ({
        ...result,
        id: s.repeat(32),
        hero: 1,
        won: true,
        goal: false,
      })),
    );
    expect(progress(wins)).toMatchObject({ xp: 400, level: 3, into: 100 });
    expect(progress(wins, 1).xp).toBe(200);
    expect(requirement(wins, 1, "Ambush")).toBe("");
    expect(requirement(wins, 1, "Undercurrent")).toBe("Profile level 4");
  });
  it("requires a finished Solo match with a stable identity", () => {
    const v = {
      solo: true,
      watch: false,
      id: result.id,
      winner: 1,
      stats: { ...empty, distantHits: 2 },
      seats: [{ hero: 6 }],
    };
    expect(completion(v)).toEqual(result);
    for (const change of [
      { watch: true },
      { solo: false },
      { id: null },
      { id: "bad" },
      { winner: null },
    ])
      expect(completion({ ...v, ...change })).toBeUndefined();
  });
  it("evaluates each goal from the corresponding match facts", () => {
    const facts = [
      { wellMana: 3 },
      { spells: 3 },
      { responses: 2 },
      { summons: 4 },
      { heroAttacks: 1, spells: 1 },
      { unitKills: 1 },
      { distantHits: 2 },
      { buildings: 2 },
    ];
    goals.forEach((g, i) => {
      expect(g.met(empty)).toBe(false);
      expect(g.met({ ...empty, ...facts[i] })).toBe(true);
    });
    expect(goals[4].met({ ...empty, spells: 4 })).toBe(false);
  });
  it("round-trips temporary progress and rejects invalid imports", () => {
    const store = profileStore();
    store([result], "Juniper");
    const backup = parseProfile(JSON.stringify(store()));
    expect(store(backup.results).results).toEqual([result]);
    expect(backup.name).toBe("Juniper");
    for (const bad of [
      { version: 2 },
      { results: [result, result] },
      { results: [{ ...result, hero: 8 }] },
      { results: [{ ...result, won: 1 }] },
    ])
      expect(() =>
        parseProfile(JSON.stringify({ ...backup, ...bad })),
      ).toThrow();
  });
});

it("retains a corrupt profile and retries a failed write without double credit", () => {
  let saved: string | null = "broken";
  let full = true;
  const store = profileStore({
    getItem: () => saved,
    setItem: (_, text) => {
      if (full) throw Error("Full");
      saved = text;
    },
  });
  expect(() => store([result])).toThrow();
  expect(saved).toBe("broken");
  saved = null;
  expect(() => store([result])).toThrow("Full");
  expect(store().results).toEqual([]);
  full = false;
  expect(store([result]).results).toEqual([result]);
  full = true;
  expect(store([result]).results).toEqual([result]);
});
