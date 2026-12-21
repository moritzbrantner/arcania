import { expect, it } from "vitest";
import type { CardDefinition } from "../types/cardWorkshop";
import { matchesCardSearch, parseCardSearch } from "./cardDraftSearch";

const definitions: CardDefinition[] = [
  { id: "ember-squire", name: "Ember Squire", rarity: "basic", cost: 1, text: "A loyal squire.", kind: { type: "unit", attack: 2, armor: 1, maxAp: 2 }, taxonomy: { faction: "ember-court", element: "fire", traits: ["loyal"], families: ["knights"] } },
  { id: "fire-bolt", name: "Fire Bolt", rarity: "advanced", cost: 2, text: "Burns a target.", kind: { type: "spell", range: 3, priority: 1, effect: { type: "damage", amount: 3 } }, taxonomy: { element: "fire" } },
  { id: "meteor", name: "Meteor", rarity: "rare", cost: 6, text: "Falls from the sky.", kind: { type: "spell", range: 4, priority: 2, effect: { type: "areaDamage", amount: 2, radius: 1 } } },
  { id: "war-banner", name: "War Banner", rarity: "advanced", cost: 3, text: "Rallies nearby Units.", kind: { type: "building", effect: { type: "auraStatBonus", range: 2, targets: "unitsOnly", attack: 1, armor: 0, maxAp: 0 } } },
  { id: "spear", name: "Spear", rarity: "basic", cost: 2, text: "A long reach.", kind: { type: "item", range: 1, passive: { type: "statBonus", attack: 1, armor: 0, maxAp: 0 }, active: { type: "damageTarget", amount: 2, range: 2 } } },
  { id: "mana-well", name: "Mana Well", rarity: "basic", cost: 0, text: "", kind: { type: "manaSource" } },
];

function search(query: string) {
  const parsed = parseCardSearch(query);
  if (parsed.status !== "valid") throw new Error(`invalid search ${query}: ${parsed.problems.join(" ")}`);
  return definitions.filter((definition) => matchesCardSearch(definition, parsed.terms)).map((definition) => definition.id);
}

it("an empty search matches every Draft", () => {
  expect(search("   ")).toEqual(definitions.map((definition) => definition.id));
});

it("matches words against name and authored text", () => {
  expect(search("squire")).toEqual(["ember-squire"]);
  expect(search("SKY")).toEqual(["meteor"]);
  expect(search('"long reach"')).toEqual(["spear"]);
  expect(search('"type:spell"')).toEqual([]);
});

it("filters by type, rarity and every typed effect in the definition", () => {
  expect(search("type:spell")).toEqual(["fire-bolt", "meteor"]);
  expect(search("type:mana-source")).toEqual(["mana-well"]);
  expect(search("rarity:rare")).toEqual(["meteor"]);
  expect(search("effect:damage")).toEqual(["fire-bolt"]);
  expect(search("effect:area-damage")).toEqual(["meteor"]);
  expect(search("effect:auraStatBonus")).toEqual(["war-banner"]);
  expect(search("effect:damageTarget")).toEqual(["spear"]);
  expect(search("effect:statBonus")).toEqual(["spear"]);
  expect(search("effect:unknownThing")).toEqual([]);
});

it("filters by taxonomy tags", () => {
  expect(search("tag:fire")).toEqual(["ember-squire", "fire-bolt"]);
  expect(search("tag:knights")).toEqual(["ember-squire"]);
  expect(search("element:fire faction:ember-court")).toEqual(["ember-squire"]);
  expect(search("trait:loyal")).toEqual(["ember-squire"]);
  expect(search("family:loyal")).toEqual([]);
});

it("compares numeric fields and never matches a definition without the field", () => {
  expect(search("cost<=1")).toEqual(["ember-squire", "mana-well"]);
  expect(search("cost:2")).toEqual(["fire-bolt", "spear"]);
  expect(search("cost=2")).toEqual(["fire-bolt", "spear"]);
  expect(search("cost>3")).toEqual(["meteor"]);
  expect(search("cost>=3")).toEqual(["meteor", "war-banner"]);
  expect(search("cost<1")).toEqual(["mana-well"]);
  // Range is read from the Card and from its effects: the Building aura and the Spear's active both count.
  expect(search("range>=2")).toEqual(["fire-bolt", "meteor", "war-banner", "spear"]);
  expect(search("range:2")).toEqual(["war-banner", "spear"]);
  // Stats are the Unit's own, not bonuses an effect grants.
  expect(search("attack>=1")).toEqual(["ember-squire"]);
  expect(search("ap:2 armor<2")).toEqual(["ember-squire"]);
});

it("combines terms and exclusions", () => {
  expect(search("tag:fire type:spell cost<=2")).toEqual(["fire-bolt"]);
  expect(search("-type:spell cost>=2")).toEqual(["war-banner", "spear"]);
  expect(search("range>=2 -effect:damage -rarity:rare")).toEqual(["war-banner", "spear"]);
  // Words read name and text only: the Squire is fire-tagged but its text never says so.
  expect(search("-fire -mana")).toEqual(["ember-squire", "meteor", "war-banner", "spear"]);
});

it("reports invalid syntax and unsupported predicates instead of matching nothing", () => {
  expect(parseCardSearch("trigger:onPlay")).toEqual({ status: "invalid", problems: ["Card definitions do not have trigger hooks yet, so trigger: cannot be searched."] });
  expect(parseCardSearch("colour:red")).toMatchObject({ status: "invalid", problems: [expect.stringContaining("Unknown search field “colour”")] });
  expect(parseCardSearch("type:dragon")).toMatchObject({ status: "invalid", problems: ["Unknown Card type “dragon”. Card types: unit, spell, item, building, manaSource."] });
  expect(parseCardSearch("rarity:epic")).toMatchObject({ status: "invalid", problems: [expect.stringContaining("Unknown rarity “epic”")] });
  expect(parseCardSearch("cost<=cheap")).toMatchObject({ status: "invalid", problems: ["cost<= needs a whole number, for example cost<=3."] });
  expect(parseCardSearch("type>2")).toMatchObject({ status: "invalid", problems: ["type does not support >; use type:value."] });
  expect(parseCardSearch("tag:")).toMatchObject({ status: "invalid", problems: ["tag: needs a value."] });
  expect(parseCardSearch('name "unterminated')).toMatchObject({ status: "invalid", problems: [expect.stringContaining("closing quote")] });
  // Every problem in a compound search is reported at once.
  expect(parseCardSearch("type:spell trigger:onPlay cost>x")).toMatchObject({ status: "invalid", problems: [expect.stringContaining("trigger"), expect.stringContaining("cost>")] });
});
