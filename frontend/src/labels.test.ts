import { describe, expect, it } from "vitest";
import type { Card } from "./types";
import { eventDetail, eventTitle, kindSummary } from "./labels";

describe("labels", () => {
  it("renders Barbarian kill mana replay events", () => {
    const event = {
      type: "manaGained",
      side: "player",
      amount: 2,
      source: {
        type: "barbarianKill",
        heroId: "player-hero",
        unitId: "opponent-unit",
      },
    } as const;

    expect(eventTitle(event)).toBe("You gained mana");
    expect(eventDetail(event)).toBe("player-hero gained 2 mana from destroying opponent-unit.");
  });
});

describe("spell effect labels", () => {
  it("lists sequence steps in resolution order", () => {
    const card = {
      id: "strike-then-study",
      templateId: "strike-then-study",
      name: "Strike then Study",
      rarity: "basic",
      cost: 1,
      text: "",
      kind: {
        type: "spell",
        range: 2,
        priority: 0,
        effect: {
          type: "sequence",
          steps: [
            { type: "damage", amount: 2 },
            { type: "draw", amount: 1 },
          ],
        },
      },
    } as const satisfies Card;

    expect(kindSummary(card)).toBe("damage 2, then draw 1 rng 2 pri 0");
  });
});

describe("effect step labels", () => {
  it("names each step's condition and caster-Hero selector", () => {
    const card = {
      id: "reap",
      templateId: "reap",
      name: "Reap",
      rarity: "basic",
      cost: 1,
      text: "",
      kind: {
        type: "spell",
        range: 1,
        priority: 0,
        effect: {
          type: "sequence",
          steps: [
            { type: "damage", amount: 2 },
            { type: "heal", amount: 2, selector: "casterHero", condition: { type: "targetDestroyed" } },
          ],
        },
      },
    } as const satisfies Card;

    expect(kindSummary(card)).toBe("damage 2, then if destroyed heal 2 own hero rng 1 pri 0");
  });
});

describe("unit hook labels", () => {
  it("lists summon hooks before play hooks", () => {
    const card = {
      id: "acolyte",
      templateId: "acolyte",
      name: "Acolyte",
      rarity: "basic",
      cost: 1,
      text: "",
      kind: {
        type: "unit",
        attack: 1,
        armor: 2,
        maxAp: 2,
        hooks: [
          { on: "play", steps: [{ type: "draw", amount: 1 }] },
          { on: "summon", steps: [{ type: "buff", attack: 1, armor: 0 }, { type: "heal", amount: 2, selector: "casterHero" }] },
        ],
      },
    } as const satisfies Card;

    expect(kindSummary(card)).toBe("1/2 ap 2 · on summon: +1/+0, then heal 2 own hero · on play: draw 1");
  });
});
