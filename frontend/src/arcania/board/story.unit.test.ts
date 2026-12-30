import { describe, expect, it } from "vitest";
import type { Catalog, Hex, Piece, View } from "../engine";
import { follows, story } from "./story";

const catalog = {
  cards: [
    {
      id: "ember-lance",
      kind: { type: "spell", effect: { type: "damage", amount: 2 } },
    },
    {
      id: "gust",
      kind: {
        type: "spell",
        effect: { type: "shift", pull: false, amount: 0 },
      },
    },
    { id: "ember-squire", kind: { type: "unit" } },
    {
      id: "mirror-step",
      kind: { type: "spell", effect: { type: "exchange", shield: 0 } },
    },
  ],
} as unknown as Catalog;
const piece = (pos: Hex, owner: number, hp = 5) =>
  ({ pos, owner, unit: 2, hp, max: 5, shield: 0 }) as Piece;
type Effect = Partial<View["stack"][number]>;
function view(
  commands: number,
  pieces: [number, Piece][],
  more: Partial<View> & { effects?: Effect[] } = {},
) {
  const { effects = [], ...rest } = more;
  return {
    id: "m",
    seed: 1,
    seats: [{}, {}],
    commands,
    recap: "Something · resolved",
    pieces: pieces.map(([id, piece]) => ({ id, piece, name: "" })),
    buildings: [],
    sites: [],
    stack: effects.map((e) => ({
      card: null,
      activation: null,
      name: "",
      owner: 0,
      source: 0,
      ...e,
    })),
    ...rest,
  } as unknown as View;
}
const types = (prev: View, next: View) =>
  story(prev, next, catalog).map((b) => b.type);

describe("What the board tells", () => {
  it("only follows the next command of the same match", () => {
    const first = view(3, []);
    expect(follows(first, view(4, []))).toBe(true);
    expect(follows(first, view(9, []))).toBe(false);
    expect(follows(first, view(4, [], { seed: 2 }))).toBe(false);
  });
  it("walks a piece to its new hex", () => {
    const beats = story(
      view(1, [[0, piece([0, 3], 0)]]),
      view(2, [[0, piece([0, 2], 0)]]),
      catalog,
    );
    expect(beats).toEqual([
      { type: "move", id: 0, from: [0, 3], to: [0, 2], how: "walk" },
    ]);
  });
  it("turns an attacker to its target, then strikes, answers and advances", () => {
    const attack: Effect = { source: 0, target: [0, 1] };
    const before = view(1, [
      [0, piece([0, 2], 0)],
      [4, piece([0, 1], 1, 2)],
    ]);
    const aimed = view(
      2,
      before.pieces.map((p) => [p.id, p.piece]),
      {
        effects: [attack],
      },
    );
    expect(story(before, aimed, catalog)).toEqual([
      { type: "aim", id: 0, at: [0, 1] },
    ]);
    const done = view(3, [[0, piece([0, 1], 0, 4)]]);
    const beats = story(aimed, done, catalog);
    expect(beats[0]).toEqual({
      type: "strike",
      id: 0,
      at: [0, 1],
      target: 4,
      answer: true,
    });
    expect(beats.map((b) => b.type)).toEqual([
      "strike",
      "change",
      "fall",
      "move",
    ]);
  });
  it("shows a Spell from its caster, in its element", () => {
    const prev = view(
      1,
      [
        [0, piece([0, 3], 0)],
        [1, piece([0, 1], 1)],
      ],
      { effects: [{ card: 0, source: 0, target: [0, 1] }] },
    );
    const [cast, change] = story(
      prev,
      view(2, [
        [0, piece([0, 3], 0)],
        [1, piece([0, 1], 1, 3)],
      ]),
      catalog,
    );
    expect(cast).toMatchObject({
      type: "cast",
      shape: "bolt",
      element: "fire",
    });
    expect(change).toMatchObject({ changes: [{ id: 1, hp: -2, shield: 0 }] });
  });
  it("slides who is pushed and swaps who trade places", () => {
    const pieces: [number, Piece][] = [
      [0, piece([0, 3], 0)],
      [1, piece([0, 1], 1)],
    ];
    const pushed = story(
      view(1, pieces, { effects: [{ card: 1, target: [0, 1] }] }),
      view(2, [pieces[0], [1, piece([0, 0], 1)]]),
      catalog,
    );
    expect(pushed.at(-1)).toMatchObject({ type: "move", how: "slide" });
    const swapped = story(
      view(1, pieces, { effects: [{ card: 3, target: [0, 1] }] }),
      view(2, [
        [0, piece([0, 1], 0)],
        [1, piece([0, 3], 1)],
      ]),
      catalog,
    );
    expect(
      swapped.filter((b) => b.type === "move" && b.how === "blink"),
    ).toHaveLength(2);
  });
  it("says when an effect came to nothing", () => {
    expect(
      types(
        view(1, [], { effects: [{ card: 0, target: [1, 0] }] }),
        view(2, [], { recap: "Ember Lance · target or source lost" }),
      ),
    ).toEqual(["fizzle"]);
  });
});
