import { describe, expect, it } from "vitest";
import expansion from "../../../../rune-lanes-core/src/arcania/muster-cards.jsonl?raw";
import content from "../../../../rune-lanes-core/src/arcania/cards.jsonl?raw";
import type { Card } from "../engine";
import { buildings, elementOf, lookOf, stranger, units } from "./cast";

const cards = (content + expansion)
  .trim()
  .split("\n")
  .map((line): Card => JSON.parse(line));
const ofKind = (type: string) => cards.filter((c) => c.kind.type === type);

describe("Who stands on the board", () => {
  it("has a figure for every Unit and a model for every Building", () => {
    expect(Object.keys(units).sort()).toEqual(
      ofKind("unit")
        .map((c) => c.id)
        .sort(),
    );
    expect(Object.keys(buildings).sort()).toEqual(
      ofKind("building")
        .map((c) => c.id)
        .sort(),
    );
  });
  it("tells any two Units apart by more than their colours", () => {
    const shapes = Object.entries(units).map(
      ([id, look]) =>
        [
          JSON.stringify([
            look.parts?.map((p) => (typeof p === "string" ? p : p[0])),
            look.creature,
            look.with,
            look.size,
          ]),
          id,
        ] as const,
    );
    expect(new Map(shapes).size).toBe(shapes.length);
  });
  it("gives a Card nobody has described the look of its family", () => {
    const unit = (kind: object): Card => ({
      id: "new-card",
      name: "New Card",
      cost: 3,
      rarity: "basic",
      summonOrigin: false,
      text: "",
      kind: { type: "unit", attack: 1, armor: 2, maxAp: 2, ...kind },
    });
    expect(lookOf(unit({}))).toEqual(stranger(unit({})));
    expect(stranger(unit({ ranged: true })).shot).toBe("arrow");
    expect(stranger(unit({ armor: 6 })).stance).toBe("heavy");
  });
  it("reads an element from a Spell's name", () => {
    expect(elementOf("ember-lance")).toBe("fire");
    expect(elementOf("ice-prison")).toBe("frost");
    expect(elementOf("thunder-rail")).toBe("storm");
    expect(elementOf("runic-insight")).toBe("arcane");
  });
});
