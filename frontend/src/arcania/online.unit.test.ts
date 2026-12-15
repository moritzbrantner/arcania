import { describe, expect, it } from "vitest";
import { acceptLoadout, checkMove } from "./duel";
import type { Catalog } from "./engine";

describe("Duel peer messages", () => {
  const engine = {
    catalog: {
      heroes: [{}],
      decks: [{}],
      cards: [{}, {}],
      runes: [{ id: "Surge" }],
    } as Catalog,
    validate: (counts: number[]) =>
      counts[0] === 2 ? undefined : "Invalid deck",
  };
  it("keeps only catalog loadout fields and checks custom decks", () => {
    const seat = { hero: 0, deck: 0, rune: "Surge", counts: [2, 1] };
    expect(acceptLoadout({ ...seat, seed: 42 }, engine)).toEqual(seat);
    for (const edit of [
      { hero: -1 },
      { deck: 2 },
      { rune: "unknown" },
      { counts: [2] },
      { counts: [2, -1] },
      { counts: [1, 1] },
    ]) {
      expect(() => acceptLoadout({ ...seat, ...edit }, engine)).toThrow();
    }
  });
  it("rejects stale, out-of-turn, post-game and malformed choices before WebAssembly", () => {
    const view = { actor: 1, commands: 3, winner: null };
    expect(checkMove(view, 1, 3, 0)).toBe(0);
    for (const [actor, number, index] of [
      [0, 3, 0],
      [1, 2, 0],
      [1, 4, 0],
      [1, 3, -1],
      [1, 3, 1.2],
      [1, 3, 2 ** 32],
    ])
      expect(() => checkMove(view, actor, number, index)).toThrow();
    expect(() => checkMove({ ...view, winner: 1 }, 1, 3, 0)).toThrow();
  });
});
