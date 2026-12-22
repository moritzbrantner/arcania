import type { CardDefinition } from "../types/cardWorkshop";

/**
 * Mechanic-aware Draft Library search. Every predicate reads the saved, core-validated
 * `CardDefinition` fields directly; nothing here models gameplay.
 *
 * Syntax: whitespace-separated terms that must all match; `-term` excludes; `"..."` quotes a value.
 * - bare words match the Card name or authored text
 * - `type:spell`, `rarity:rare`, `effect:damage`
 * - `tag:fire` (any taxonomy tag), `faction:`, `element:`, `trait:`, `family:`
 * - `cost`, `range`, `attack`, `armor`, `ap` with `:` / `=` / `<` / `<=` / `>` / `>=` and a whole number
 */
export type CardSearchTerm = { negated: boolean; test: (definition: CardDefinition) => boolean };

export type CardSearch =
  | { status: "valid"; terms: CardSearchTerm[] }
  | { status: "invalid"; problems: string[] };

type Comparison = ":" | "=" | "<" | "<=" | ">" | ">=";

const CARD_TYPES = ["unit", "spell", "item", "building", "manaSource"] as const;
const RARITIES = ["basic", "advanced", "rare"] as const;
const TAXONOMY_FIELDS = { faction: "faction", element: "element", trait: "traits", family: "families" } as const;
const NUMERIC_FIELDS = ["cost", "range", "attack", "armor", "ap"] as const;
const TEXT_FIELDS = ["type", "rarity", "effect", "tag", ...Object.keys(TAXONOMY_FIELDS)] as const;
/** Predicates the syntax knows but Card definitions cannot answer yet; they get a reason instead of matching nothing. */
const UNSUPPORTED_FIELDS: Record<string, string> = {
  trigger: "Card definitions do not have trigger hooks yet, so trigger: cannot be searched.",
};
export const SUPPORTED_SEARCH_FIELDS = [...TEXT_FIELDS, ...NUMERIC_FIELDS];

export function parseCardSearch(query: string): CardSearch {
  const tokens = tokenize(query);
  if (typeof tokens === "string") return { status: "invalid", problems: [tokens] };
  const terms: CardSearchTerm[] = [];
  const problems: string[] = [];
  for (const token of tokens) {
    const result = parseTerm(token.text, token.literal);
    if (typeof result === "string") problems.push(result);
    else terms.push({ negated: token.negated, test: result });
  }
  return problems.length > 0 ? { status: "invalid", problems } : { status: "valid", terms };
}

export function matchesCardSearch(definition: CardDefinition, terms: CardSearchTerm[]) {
  return terms.every((term) => term.test(definition) !== term.negated);
}

/** `literal`: the whole term is quoted, so it is a word search even if it looks like `field:value`. */
type Token = { text: string; negated: boolean; literal: boolean };

function tokenize(query: string): Token[] | string {
  const tokens: Token[] = [];
  let index = 0;
  while (index < query.length) {
    if (/\s/.test(query[index])) { index += 1; continue; }
    let negated = false;
    if (query[index] === "-" && index + 1 < query.length && !/\s/.test(query[index + 1])) { negated = true; index += 1; }
    let text = "";
    const literal = query[index] === '"';
    while (index < query.length && !/\s/.test(query[index])) {
      if (query[index] === '"') {
        const end = query.indexOf('"', index + 1);
        if (end === -1) return "A quoted value is missing its closing quote (\").";
        text += query.slice(index + 1, end);
        index = end + 1;
      } else {
        text += query[index];
        index += 1;
      }
    }
    if (text) tokens.push({ text, negated, literal });
  }
  return tokens;
}

function parseTerm(text: string, literal: boolean): ((definition: CardDefinition) => boolean) | string {
  const match = literal ? null : /^([a-z]+)(<=|>=|:|=|<|>)(.*)$/i.exec(text);
  if (!match) {
    const needle = text.toLowerCase();
    return (definition) => definition.name.toLowerCase().includes(needle) || definition.text.toLowerCase().includes(needle);
  }
  const field = match[1].toLowerCase();
  const comparison = match[2] as Comparison;
  const value = match[3];
  if (field in UNSUPPORTED_FIELDS) return UNSUPPORTED_FIELDS[field];
  if ((NUMERIC_FIELDS as readonly string[]).includes(field)) {
    if (!/^-?\d+$/.test(value)) return `${field}${comparison} needs a whole number, for example ${field}<=3.`;
    return numericTest(field as (typeof NUMERIC_FIELDS)[number], comparison, Number(value));
  }
  if ((TEXT_FIELDS as readonly string[]).includes(field)) {
    if (comparison !== ":" && comparison !== "=") return `${field} does not support ${comparison}; use ${field}:value.`;
    if (!value) return `${field}: needs a value.`;
    return textTest(field, value);
  }
  return `Unknown search field “${match[1]}”. Supported fields: ${[...SUPPORTED_SEARCH_FIELDS, ...Object.keys(UNSUPPORTED_FIELDS)].join(", ")}.`;
}

function textTest(field: string, value: string): ((definition: CardDefinition) => boolean) | string {
  const wanted = normalize(value);
  if (field === "type") {
    const type = CARD_TYPES.find((candidate) => normalize(candidate) === wanted);
    if (!type) return `Unknown Card type “${value}”. Card types: ${CARD_TYPES.join(", ")}.`;
    return (definition) => definition.kind.type === type;
  }
  if (field === "rarity") {
    const rarity = RARITIES.find((candidate) => candidate === wanted);
    if (!rarity) return `Unknown rarity “${value}”. Rarities: ${RARITIES.join(", ")}.`;
    return (definition) => definition.rarity === rarity;
  }
  if (field === "effect") return (definition) => effectTypes(definition).some((type) => normalize(type) === wanted);
  const tags = field === "tag" ? Object.values(TAXONOMY_FIELDS) : [TAXONOMY_FIELDS[field as keyof typeof TAXONOMY_FIELDS]];
  return (definition) => tags.some((key) => [definition.taxonomy?.[key] ?? []].flat().some((tag) => normalize(tag) === wanted));
}

function numericTest(field: (typeof NUMERIC_FIELDS)[number], comparison: Comparison, wanted: number) {
  const compare = (actual: number) => {
    switch (comparison) {
      case "<": return actual < wanted;
      case "<=": return actual <= wanted;
      case ">": return actual > wanted;
      case ">=": return actual >= wanted;
      default: return actual === wanted;
    }
  };
  return (definition: CardDefinition) => numericValues(definition, field).some(compare);
}

/** Values a numeric field reads; a definition without the field matches no comparison. */
function numericValues(definition: CardDefinition, field: (typeof NUMERIC_FIELDS)[number]): number[] {
  const kind = definition.kind as Record<string, unknown>;
  if (field === "cost") return [definition.cost];
  // Range lives on the Card (Spells, Items) or on its effect (Buildings, Item actives): any of them counts.
  if (field === "range") return collect(kind, (key, value) => key === "range" && typeof value === "number") as number[];
  // Stats are the Card's own (Unit) stats, never the bonus an effect grants.
  const own = kind[field === "ap" ? "maxAp" : field];
  return typeof own === "number" ? [own] : [];
}

/** Every typed effect object below the Card kind (Spell effect, Building effect, Item passive and active). */
function effectTypes(definition: CardDefinition): string[] {
  const types: string[] = [];
  for (const value of Object.values(definition.kind as Record<string, unknown>)) {
    collect(value, (key, nested) => { if (key === "type" && typeof nested === "string") types.push(nested); return false; });
  }
  return types;
}

function collect(value: unknown, pick: (key: string, value: unknown) => boolean, found: unknown[] = []): unknown[] {
  if (Array.isArray(value)) value.forEach((item) => collect(item, pick, found));
  else if (typeof value === "object" && value !== null) {
    for (const [key, nested] of Object.entries(value)) {
      if (pick(key, nested)) found.push(nested);
      collect(nested, pick, found);
    }
  }
  return found;
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[\s_-]/g, "");
}
