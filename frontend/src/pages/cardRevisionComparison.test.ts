import { expect, it } from "vitest";
import type { CardDefinition } from "../types/cardWorkshop";
import { compareDefinitions, type DefinitionComparison } from "./cardRevisionComparison";

const spell: CardDefinition = {
  id: "ember-bolt", name: "Ember Bolt", rarity: "advanced", cost: 2, text: "",
  kind: { type: "spell", range: 3, priority: 2, effect: { type: "statBuff", attack: 1, armor: 0, maxAp: 1, targets: "unitsOnly" } },
};

function rows(comparison: DefinitionComparison) {
  return Object.fromEntries(comparison.sections.flatMap((section) => section.rows.map((row) => [row.label, [row.draft, row.published, row.status]])));
}

it("reports identical definitions as unchanged and ignores the published catalog ID", () => {
  const comparison = compareDefinitions(spell, { ...spell, id: "custom-catalog-id" }, { draft: "Buff.", published: "Buff." });
  expect(comparison.changedCount).toBe(0);
  expect(comparison.sections.map((section) => section.title)).toEqual(["Card", "Stats", "Effects and targeting", "Rules text"]);
  expect(rows(comparison)["Effect targets"]).toEqual(["Units only", "Units only", "unchanged"]);
});

it("pairs stats, effects, targeting and rules text with exact values", () => {
  const published: CardDefinition = { ...spell, cost: 3, kind: { type: "spell", range: 3, priority: 2, effect: { type: "damage", amount: 2 } } };
  const comparison = compareDefinitions(spell, published, { draft: "Grant +1 attack.", published: "Deal 2 damage." });
  const byLabel = rows(comparison);
  expect(byLabel["Mana cost"]).toEqual(["2", "3", "changed"]);
  expect(byLabel["Spell range"]).toEqual(["3", "3", "unchanged"]);
  expect(byLabel["Spell effect"]).toEqual(["Stat buff", "Damage", "changed"]);
  expect(byLabel["Effect amount"]).toEqual(["Not present", "2", "changed"]);
  expect(byLabel["Effect targets"]).toEqual(["Units only", "Not present", "changed"]);
  expect(byLabel["Rules text"]).toEqual(["Grant +1 attack.", "Deal 2 damage.", "changed"]);
  expect(comparison.changedCount).toBe(8);
});

it("keeps omitted optional Item fields distinct from their core defaults", () => {
  const item: CardDefinition = {
    id: "iron-band", name: "Iron Band", rarity: "basic", cost: 1, text: "",
    kind: { type: "item", range: 1, passive: { type: "statBonus", attack: 0, armor: 1, maxAp: 0 }, active: { type: "draw", amount: 1 } },
  };
  const explicit: CardDefinition = { ...item, kind: { ...item.kind, targets: "unitsOnly", active: { type: "draw", amount: 1, priority: 0 } } as CardDefinition["kind"] };
  const byLabel = rows(compareDefinitions(item, explicit, { draft: null, published: null }));
  expect(byLabel["Item targets"]).toEqual(["Not set", "Units only", "changed"]);
  expect(byLabel["Active priority"]).toEqual(["Not set", "0", "changed"]);
  expect(byLabel["Passive armor"]).toEqual(["1", "1", "unchanged"]);
  expect(byLabel["Rules text"]).toEqual(["Unavailable", "Unavailable", "notCompared"]);
});

it("adds tags only when either side has taxonomy", () => {
  const tagged: CardDefinition = { ...spell, taxonomy: { faction: "ember", traits: ["arcane", "fast"] } };
  const comparison = compareDefinitions(tagged, spell, { draft: null, published: "Buff." });
  expect(comparison.sections.map((section) => section.title)).toContain("Tags");
  expect(rows(comparison)["Traits"]).toEqual(["arcane, fast", "None", "changed"]);
  expect(rows(comparison)["Element"]).toEqual(["None", "None", "unchanged"]);
  expect(rows(comparison)["Rules text"]).toEqual(["Unavailable", "Buff.", "notCompared"]);
});
