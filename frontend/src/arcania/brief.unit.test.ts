import { describe, expect, it } from "vitest";
import expansion from "../../../rune-lanes-core/src/arcania/muster-cards.jsonl?raw";
import content from "../../../rune-lanes-core/src/arcania/cards.jsonl?raw";
import { brief, type Kind } from "./brief";

const cards = (content + expansion)
  .trim()
  .split("\n")
  .map((line): { id: string; kind: Kind } => JSON.parse(line));
describe("Card face summaries", () => {
  it("describes every published Card without requiring selection", () => {
    for (const card of cards) {
      const caption = brief(card);
      expect(caption, card.id).toBeTruthy();
      expect(caption, card.id).not.toMatch(/undefined|null|NaN/);
      expect(caption.length, card.id).toBeLessThanOrEqual(60);
    }
  });
  it.each([
    ["stoneguard", "1 attack · 4 armor\n2 AP"],
    ["starcore-engine", "+1 attack, +1 AP · 1 AP: Draw 2"],
    ["mana-well", "Occupy for +1 Mana next turn."],
    ["spark-jolt", "Deal 1 damage to an enemy."],
  ])("explains %s", (id, caption) => {
    const card = cards.find((c) => c.id === id);
    if (!card) {
      throw new Error("Missing " + id);
    }
    expect(brief(card)).toBe(caption);
  });
});
