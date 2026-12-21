import { rarityLabel } from "../deckHelpers";
import type { BuffTargetPolicy } from "../types";
import type { CardDefinition } from "../types/cardWorkshop";
import { BUILDING_EFFECT_LABELS, ITEM_ACTIVE_LABELS, SPELL_EFFECT_LABELS, TARGET_POLICIES } from "./CardDraftEditor";
import { KIND_LABELS } from "./CardDraftPreview";

/** Shown when a field exists on one side only (for example after the effect type changed). */
export const NOT_PRESENT = "Not present";
/** Shown for an optional field the definition leaves out; the exact stored value, not the core default. */
export const NOT_SET = "Not set";

export type ComparisonStatus = "changed" | "unchanged" | "notCompared";
export type ComparisonRow = { label: string; draft: string; published: string; status: ComparisonStatus };
export type ComparisonSection = { title: string; rows: ComparisonRow[] };
export type DefinitionComparison = { sections: ComparisonSection[]; changedCount: number };

/** Core mechanical text for each side; `null` while unavailable (checking, invalid or failed). */
export type RulesTextPair = { draft: string | null; published: string | null };

type Fields = [label: string, value: string][];

const FIELD_LABELS: Record<string, string> = {
  attack: "attack", armor: "armor", maxAp: "AP", amount: "amount", range: "range", radius: "radius", priority: "priority", targets: "targets",
};

const TARGET_LABELS = Object.fromEntries(TARGET_POLICIES.map((policy) => [policy.value, policy.label])) as Record<BuffTargetPolicy, string>;

function exact(key: string, value: unknown): string {
  if (value === undefined) return NOT_SET;
  if (typeof value === "number" && Number.isNaN(value)) return "Missing";
  if (key === "targets" && typeof value === "string" && value in TARGET_LABELS) return TARGET_LABELS[value as BuffTargetPolicy];
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Every field of an effect object except its type, in the definition's own key order. */
function effectFields(prefix: string, effect: object | undefined, optional: string[] = []): Fields {
  const record = (effect ?? {}) as Record<string, unknown>;
  const keys = [...Object.keys(record).filter((key) => key !== "type"), ...optional.filter((key) => !(key in record))];
  return keys.map((key) => [`${prefix} ${FIELD_LABELS[key] ?? key}`, exact(key, record[key])]);
}

function cardFields(definition: CardDefinition): Fields {
  return [
    ["Name", definition.name],
    ["Card text", definition.text],
    ["Rarity", rarityLabel(definition.rarity)],
    ["Kind", KIND_LABELS[definition.kind.type]],
  ];
}

function statFields(definition: CardDefinition): Fields {
  const kind = definition.kind;
  const stats: Fields = [["Mana cost", exact("cost", definition.cost)]];
  switch (kind.type) {
    case "unit": return [...stats, ["Unit attack", exact("attack", kind.attack)], ["Unit armor", exact("armor", kind.armor)], ["Unit AP", exact("maxAp", kind.maxAp)]];
    case "spell": return [...stats, ["Spell range", exact("range", kind.range)], ["Spell priority", exact("priority", kind.priority)]];
    case "item": return [...stats, ["Item range", exact("range", kind.range)], ...effectFields("Passive", kind.passive)];
    default: return stats;
  }
}

function effectSectionFields(definition: CardDefinition): Fields {
  const kind = definition.kind;
  switch (kind.type) {
    case "spell": return [["Spell effect", SPELL_EFFECT_LABELS[kind.effect.type]], ...effectFields("Effect", kind.effect)];
    case "building": return [["Building effect", BUILDING_EFFECT_LABELS[kind.effect.type]], ...effectFields("Effect", kind.effect)];
    case "item": return [
      ["Item targets", exact("targets", kind.targets)],
      ["Item active", kind.active ? ITEM_ACTIVE_LABELS[kind.active.type] : "None"],
      ...(kind.active ? effectFields("Active", kind.active, ["priority"]) : []),
    ];
    default: return [];
  }
}

function tagFields(definition: CardDefinition): Fields {
  const taxonomy = definition.taxonomy ?? {};
  const list = (tags: string[] | undefined) => tags && tags.length > 0 ? tags.join(", ") : "None";
  return [
    ["Faction", taxonomy.faction ?? "None"],
    ["Element", taxonomy.element ?? "None"],
    ["Traits", list(taxonomy.traits)],
    ["Families", list(taxonomy.families)],
  ];
}

function hasTags(definition: CardDefinition) {
  const taxonomy = definition.taxonomy;
  return taxonomy !== undefined && (taxonomy.faction !== undefined || taxonomy.element !== undefined || (taxonomy.traits?.length ?? 0) > 0 || (taxonomy.families?.length ?? 0) > 0);
}

/** Pairs fields by label: draft order first, then fields only the published revision has. */
function pairRows(draft: Fields, published: Fields): ComparisonRow[] {
  const draftValues = new Map(draft);
  const publishedValues = new Map(published);
  const labels = [...new Set([...draft.map(([label]) => label), ...published.map(([label]) => label)])];
  return labels.map((label) => {
    const draftValue = draftValues.get(label) ?? NOT_PRESENT;
    const publishedValue = publishedValues.get(label) ?? NOT_PRESENT;
    return { label, draft: draftValue, published: publishedValue, status: draftValue === publishedValue ? "unchanged" : "changed" };
  });
}

/**
 * Structured, exact comparison of a Draft definition with a published revision. The Card ID is left out: a published
 * revision always carries the Account catalog ID while the Draft keeps its local ID. Rules text is compared only once
 * the core has described both sides.
 */
export function compareDefinitions(draft: CardDefinition, published: CardDefinition, rulesText: RulesTextPair): DefinitionComparison {
  const sections: ComparisonSection[] = [
    { title: "Card", rows: pairRows(cardFields(draft), cardFields(published)) },
    { title: "Stats", rows: pairRows(statFields(draft), statFields(published)) },
    { title: "Effects and targeting", rows: pairRows(effectSectionFields(draft), effectSectionFields(published)) },
  ];
  if (hasTags(draft) || hasTags(published)) sections.push({ title: "Tags", rows: pairRows(tagFields(draft), tagFields(published)) });
  const bothKnown = rulesText.draft !== null && rulesText.published !== null;
  sections.push({ title: "Rules text", rows: [{
    label: "Rules text",
    draft: rulesText.draft ?? "Unavailable",
    published: rulesText.published ?? "Unavailable",
    status: !bothKnown ? "notCompared" : rulesText.draft === rulesText.published ? "unchanged" : "changed",
  }] });
  const visible = sections.filter((section) => section.rows.length > 0);
  return { sections: visible, changedCount: visible.reduce((count, section) => count + section.rows.filter((row) => row.status === "changed").length, 0) };
}
