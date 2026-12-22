import { useEffect, useState } from "react";
import type { BuffTargetPolicy, BuildingEffect, CardKind, EffectCondition, EffectStep, EffectTargetSelector, ItemActiveEffect, Rarity, SpellEffect } from "../types";
import type { CardDefinition } from "../types/cardWorkshop";
import { NUMERIC_FIELD_ATTRIBUTE } from "./cardWorkshopShortcuts";

const RARITIES: { value: Rarity; label: string }[] = [
  { value: "basic", label: "Basic" }, { value: "advanced", label: "Advanced" }, { value: "rare", label: "Rare" },
];

export const TARGET_POLICIES: { value: BuffTargetPolicy; label: string }[] = [
  { value: "unitsOnly", label: "Units only" }, { value: "heroesOnly", label: "Heroes only" }, { value: "unitsAndHeroes", label: "Units and Heroes" },
];

export const SPELL_EFFECT_LABELS: Record<SpellEffect["type"], string> = {
  heal: "Heal", buff: "Buff", statBuff: "Stat buff", damage: "Damage", draw: "Draw", areaDamage: "Area damage", lineDamage: "Line damage", applyStatus: "Apply status", sequence: "Sequence",
};

export const ITEM_ACTIVE_LABELS: Record<ItemActiveEffect["type"], string> = {
  healCarrier: "Heal carrier", damageTarget: "Damage target", draw: "Draw", statMarker: "Stat marker",
};

export const BUILDING_EFFECT_LABELS: Record<BuildingEffect["type"], string> = {
  turnStartMana: "Turn-start Mana", auraStatBonus: "Aura stat bonus", activatedDamageLine: "Activated line damage",
  activatedHeal: "Activated heal", activatedStatBonus: "Activated stat bonus",
};

// Ranges the Draft API can represent (core u8/i8/i32 fields). Card validity stays with rune-lanes-core.
type Range = { min: number; max: number };
const U8: Range = { min: 0, max: 255 };
const I8: Range = { min: -128, max: 127 };
const I32: Range = { min: -2_147_483_648, max: 2_147_483_647 };

/** One precise numeric control: its label, current value, representable range and how it writes back. */
type NumericField = { label: string; value: number; range: Range; set: (value: number) => CardDefinition };

function metadataFields(definition: CardDefinition): NumericField[] {
  return [{ label: "Mana cost", value: definition.cost, range: U8, set: (cost) => ({ ...definition, cost }) }];
}

function kindFields(definition: CardDefinition): NumericField[] {
  const kind = definition.kind;
  const withKind = (next: CardKind): CardDefinition => ({ ...definition, kind: next });
  switch (kind.type) {
    case "unit": return [
      { label: "Unit attack", value: kind.attack, range: I32, set: (attack) => withKind({ ...kind, attack }) },
      { label: "Unit armor", value: kind.armor, range: I32, set: (armor) => withKind({ ...kind, armor }) },
      { label: "Unit AP", value: kind.maxAp, range: U8, set: (maxAp) => withKind({ ...kind, maxAp }) },
    ];
    case "spell": return [
      { label: "Spell range", value: kind.range, range: U8, set: (range) => withKind({ ...kind, range }) },
      { label: "Spell priority", value: kind.priority, range: U8, set: (priority) => withKind({ ...kind, priority }) },
      ...spellEffectFields(kind.effect, (effect) => withKind({ ...kind, effect })),
    ];
    case "item": {
      const { passive } = kind;
      const withPassive = (next: typeof passive) => withKind({ ...kind, passive: next });
      return [
        { label: "Item range", value: kind.range, range: U8, set: (range) => withKind({ ...kind, range }) },
        { label: "Passive attack", value: passive.attack, range: I32, set: (attack) => withPassive({ ...passive, attack }) },
        { label: "Passive armor", value: passive.armor, range: I32, set: (armor) => withPassive({ ...passive, armor }) },
        { label: "Passive AP", value: passive.maxAp, range: I8, set: (maxAp) => withPassive({ ...passive, maxAp }) },
        ...(kind.active ? itemActiveFields(kind.active, (active) => withKind({ ...kind, active })) : []),
      ];
    }
    case "building": return buildingEffectFields(kind.effect, (effect) => withKind({ ...kind, effect }));
    default: return [];
  }
}

function buildingEffectFields(effect: BuildingEffect, withEffect: (effect: BuildingEffect) => CardDefinition): NumericField[] {
  switch (effect.type) {
    case "turnStartMana":
      return [{ label: "Effect amount", value: effect.amount, range: U8, set: (amount) => withEffect({ ...effect, amount }) }];
    case "activatedDamageLine":
    case "activatedHeal": return [
      { label: "Effect range", value: effect.range, range: U8, set: (range) => withEffect({ ...effect, range }) },
      { label: "Effect amount", value: effect.amount, range: I32, set: (amount) => withEffect({ ...effect, amount }) },
    ];
    case "auraStatBonus":
    case "activatedStatBonus": return [
      { label: "Effect range", value: effect.range, range: U8, set: (range) => withEffect({ ...effect, range }) },
      { label: "Effect attack", value: effect.attack, range: I32, set: (attack) => withEffect({ ...effect, attack }) },
      { label: "Effect armor", value: effect.armor, range: I32, set: (armor) => withEffect({ ...effect, armor }) },
      { label: "Effect AP", value: effect.maxAp, range: I8, set: (maxAp) => withEffect({ ...effect, maxAp }) },
    ];
  }
}

function itemActiveFields(active: ItemActiveEffect, withActive: (active: ItemActiveEffect) => CardDefinition): NumericField[] {
  // Stored definitions may omit priority (the core defaults it to 0); it is only written once edited.
  const priority: NumericField = { label: "Active priority", value: active.priority ?? 0, range: U8, set: (priority) => withActive({ ...active, priority }) };
  switch (active.type) {
    case "healCarrier": return [
      { label: "Active amount", value: active.amount, range: I32, set: (amount) => withActive({ ...active, amount }) }, priority,
    ];
    case "damageTarget": return [
      { label: "Active amount", value: active.amount, range: I32, set: (amount) => withActive({ ...active, amount }) },
      { label: "Active range", value: active.range, range: U8, set: (range) => withActive({ ...active, range }) }, priority,
    ];
    case "draw": return [
      { label: "Active amount", value: active.amount, range: U8, set: (amount) => withActive({ ...active, amount }) }, priority,
    ];
    case "statMarker": return [
      { label: "Active attack", value: active.attack, range: I32, set: (attack) => withActive({ ...active, attack }) },
      { label: "Active armor", value: active.armor, range: I32, set: (armor) => withActive({ ...active, armor }) },
      { label: "Active AP", value: active.maxAp, range: I8, set: (maxAp) => withActive({ ...active, maxAp }) }, priority,
    ];
  }
}

function spellEffectFields(effect: SpellEffect, withEffect: (effect: SpellEffect) => CardDefinition): NumericField[] {
  switch (effect.type) {
    case "sequence":
      return effect.steps.flatMap((step, index) =>
        spellEffectFields(step, (next) => withEffect({ ...effect, steps: effect.steps.map((old, at) => (at === index ? next : old)) }))
          .map((field) => ({ ...field, label: `Step ${index + 1} ${field.label.toLowerCase()}` })),
      );
    case "heal":
    case "damage":
    case "lineDamage":
      return [{ label: "Effect amount", value: effect.amount, range: I32, set: (amount) => withEffect({ ...effect, amount }) }];
    case "draw":
      return [{ label: "Effect amount", value: effect.amount, range: U8, set: (amount) => withEffect({ ...effect, amount }) }];
    case "areaDamage": return [
      { label: "Effect amount", value: effect.amount, range: I32, set: (amount) => withEffect({ ...effect, amount }) },
      { label: "Effect radius", value: effect.radius, range: U8, set: (radius) => withEffect({ ...effect, radius }) },
    ];
    case "buff": return [
      { label: "Effect attack", value: effect.attack, range: I32, set: (attack) => withEffect({ ...effect, attack }) },
      { label: "Effect armor", value: effect.armor, range: I32, set: (armor) => withEffect({ ...effect, armor }) },
    ];
    case "statBuff": return [
      { label: "Effect attack", value: effect.attack, range: I32, set: (attack) => withEffect({ ...effect, attack }) },
      { label: "Effect armor", value: effect.armor, range: I32, set: (armor) => withEffect({ ...effect, armor }) },
      { label: "Effect AP", value: effect.maxAp, range: I8, set: (maxAp) => withEffect({ ...effect, maxAp }) },
    ];
    case "applyStatus":
      return [{ label: "Effect turns", value: effect.turns, range: U8, set: (turns) => withEffect({ ...effect, turns }) }];
  }
}

/** Problems that prevent sending the edited definition at all; the core reports everything else after saving. */
export function draftInputProblems(definition: CardDefinition): string[] {
  return [...metadataFields(definition), ...kindFields(definition)]
    .filter(({ value, range }) => !Number.isInteger(value) || value < range.min || value > range.max)
    .map(({ label, range }) => `${label} must be a whole number from ${range.min} to ${range.max}.`);
}

/**
 * Steps the numeric field labelled `label` by `delta`, clamped to what the Draft API can represent. Returns null when
 * the definition has no such field or its value is not a number yet.
 */
export function stepNumericField(definition: CardDefinition, label: string, delta: number): CardDefinition | null {
  const field = [...metadataFields(definition), ...kindFields(definition)].find((candidate) => candidate.label === label);
  if (!field || !Number.isFinite(field.value)) return null;
  return field.set(Math.min(field.range.max, Math.max(field.range.min, Math.trunc(field.value) + delta)));
}

export function CardDraftEditor({ definition, disabled, onChange }: {
  definition: CardDefinition; disabled: boolean; onChange: (definition: CardDefinition) => void;
}) {
  const kind = definition.kind;
  const mechanics = kindFields(definition);
  return <div className="card-draft-editor">
    <label className="workshop-field"><span>Card name</span><input disabled={disabled} value={definition.name} onChange={(event) => onChange({ ...definition, name: event.target.value })} /></label>
    <label className="workshop-field"><span>Card text (flavor, shown with the rules text)</span><textarea disabled={disabled} rows={2} value={definition.text} onChange={(event) => onChange({ ...definition, text: event.target.value })} /></label>
    <div className="workshop-fields">
      <label className="workshop-field"><span>Rarity</span><select disabled={disabled} value={definition.rarity} onChange={(event) => onChange({ ...definition, rarity: event.target.value as Rarity })}>{RARITIES.map((rarity) => <option key={rarity.value} value={rarity.value}>{rarity.label}</option>)}</select></label>
      {metadataFields(definition).map((field) => <IntegerField key={field.label} field={field} disabled={disabled} onChange={onChange} />)}
    </div>
    {kind.type === "spell" ? <p>Spell effect: <strong>{SPELL_EFFECT_LABELS[kind.effect.type]}</strong></p> : null}
    {kind.type === "building" ? <p>Building effect: <strong>{BUILDING_EFFECT_LABELS[kind.effect.type]}</strong></p> : null}
    {kind.type === "item" ? <p>Item active: <strong>{kind.active ? ITEM_ACTIVE_LABELS[kind.active.type] : "None"}</strong></p> : null}
    {mechanics.length > 0 ? <div className="workshop-fields">
      {mechanics.map((field) => <IntegerField key={field.label} field={field} disabled={disabled} onChange={onChange} />)}
      {kind.type === "spell" && (kind.effect.type === "statBuff" || kind.effect.type === "applyStatus") ? <TargetPolicyField label="Effect targets" value={kind.effect.targets} disabled={disabled} onChange={(targets) => onChange(withSpellTargets(definition, targets))} /> : null}
      {kind.type === "spell" && kind.effect.type === "sequence" ? kind.effect.steps.map((step, index) => <StepRoutingFields key={index} step={step} index={index} disabled={disabled} onChange={(next) => onChange(withSequenceStep(definition, index, next))} />) : null}
      {kind.type === "building" && "targets" in kind.effect ? <TargetPolicyField label="Effect targets" value={kind.effect.targets} disabled={disabled} onChange={(targets) => onChange(withBuildingTargets(definition, targets))} /> : null}
      {kind.type === "item" ? <TargetPolicyField label="Item targets" value={kind.targets ?? "unitsOnly"} disabled={disabled} onChange={(targets) => onChange({ ...definition, kind: { ...kind, targets } })} /> : null}
    </div> : null}
  </div>;
}

function withSpellTargets(definition: CardDefinition, targets: BuffTargetPolicy): CardDefinition {
  const kind = definition.kind;
  if (kind.type !== "spell" || (kind.effect.type !== "statBuff" && kind.effect.type !== "applyStatus")) return definition;
  return { ...definition, kind: { ...kind, effect: { ...kind.effect, targets } } };
}

export const STEP_SELECTOR_LABELS: Record<EffectTargetSelector, string> = { chosen: "Chosen target", casterHero: "Caster's Hero" };

export const STEP_CONDITION_LABELS: Record<EffectCondition["type"], string> = {
  targetIsHero: "If the target is a Hero", targetIsUnit: "If the target is a Unit",
  targetDamaged: "If the target is damaged", targetDestroyed: "If the target was destroyed",
};

function withSequenceStep(definition: CardDefinition, index: number, step: EffectStep): CardDefinition {
  const kind = definition.kind;
  if (kind.type !== "spell" || kind.effect.type !== "sequence") return definition;
  const steps = kind.effect.steps.map((old, at) => (at === index ? step : old));
  return { ...definition, kind: { ...kind, effect: { ...kind.effect, steps } } };
}

/**
 * Which piece a sequence step acts on and when it runs. Written as the core's data contract (default selector and
 * no condition are omitted); whether the combination is legal is reported by rune-lanes-core, not decided here.
 */
function StepRoutingFields({ step, index, disabled, onChange }: {
  step: EffectStep; index: number; disabled: boolean; onChange: (step: EffectStep) => void;
}) {
  const { selector: _selector, condition: _condition, ...effect } = step;
  const withRouting = (selector: EffectTargetSelector | undefined, condition: EffectCondition | undefined): EffectStep => ({
    ...(effect as SpellEffect),
    ...(selector && selector !== "chosen" ? { selector } : {}),
    ...(condition ? { condition } : {}),
  });
  const conditionValue = step.condition?.type ?? "always";
  return <>
    {step.type === "draw" ? null : <label className="workshop-field"><span>Step {index + 1} acts on</span><select disabled={disabled} value={step.selector ?? "chosen"} onChange={(event) => onChange(withRouting(event.target.value as EffectTargetSelector, step.condition))}>{(Object.keys(STEP_SELECTOR_LABELS) as EffectTargetSelector[]).map((value) => <option key={value} value={value}>{STEP_SELECTOR_LABELS[value]}</option>)}</select></label>}
    <label className="workshop-field"><span>Step {index + 1} runs</span><select disabled={disabled} value={conditionValue} onChange={(event) => onChange(withRouting(step.selector, event.target.value === "always" ? undefined : { type: event.target.value as EffectCondition["type"] }))}><option value="always">Always</option>{(Object.keys(STEP_CONDITION_LABELS) as EffectCondition["type"][]).map((value) => <option key={value} value={value}>{STEP_CONDITION_LABELS[value]}</option>)}</select></label>
  </>;
}

function withBuildingTargets(definition: CardDefinition, targets: BuffTargetPolicy): CardDefinition {
  const kind = definition.kind;
  if (kind.type !== "building" || !("targets" in kind.effect)) return definition;
  return { ...definition, kind: { ...kind, effect: { ...kind.effect, targets } } };
}

function IntegerField({ field, disabled, onChange }: { field: NumericField; disabled: boolean; onChange: (definition: CardDefinition) => void }) {
  const { label, value, range, set } = field;
  return <label className="workshop-field"><span>{label}</span><input type="number" {...{ [NUMERIC_FIELD_ATTRIBUTE]: label }} step={1} min={range.min} max={range.max} disabled={disabled} value={Number.isNaN(value) ? "" : value} onChange={(event) => onChange(set(event.target.valueAsNumber))} /></label>;
}

function TargetPolicyField({ label, value, disabled, onChange }: {
  label: string; value: BuffTargetPolicy; disabled: boolean; onChange: (value: BuffTargetPolicy) => void;
}) {
  return <label className="workshop-field"><span>{label}</span><select disabled={disabled} value={value} onChange={(event) => onChange(event.target.value as BuffTargetPolicy)}>{TARGET_POLICIES.map((policy) => <option key={policy.value} value={policy.value}>{policy.label}</option>)}</select></label>;
}

const CARD_KINDS: CardKind["type"][] = ["unit", "spell", "item", "building", "manaSource"];

/** Pretty-printed JSON source of a definition, as shown in the source tab. */
export function definitionSource(definition: CardDefinition): string {
  return JSON.stringify(definition, null, 2);
}

/**
 * Parses source-tab JSON into a definition the form can show. Only syntax and the shape the form needs are checked
 * here; whether the Card is valid stays with rune-lanes-core when the Draft is saved.
 */
export function parseDraftSource(text: string): { definition: CardDefinition } | { problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { problem: `JSON syntax error: ${syntaxErrorMessage(text, error)}` };
  }
  const shapeProblem = definitionShapeProblem(value);
  return shapeProblem ? { problem: shapeProblem } : { definition: value as CardDefinition };
}

function syntaxErrorMessage(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const position = /position (\d+)/.exec(message);
  if (!position || /line \d+/.test(message)) return message;
  const before = text.slice(0, Number(position[1])).split("\n");
  return `${message} (line ${before.length} column ${before[before.length - 1].length + 1})`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf(values: string[]): string {
  return values.map((value) => `"${value}"`).join(", ");
}

function definitionShapeProblem(value: unknown): string | null {
  if (!isObject(value)) return "The source must be one JSON object describing the Card.";
  for (const key of ["id", "name", "text"]) if (typeof value[key] !== "string") return `"${key}" must be a string.`;
  if (!RARITIES.some((rarity) => rarity.value === value.rarity)) return `"rarity" must be one of ${oneOf(RARITIES.map((rarity) => rarity.value))}.`;
  if (value.taxonomy !== undefined && !isObject(value.taxonomy)) return `"taxonomy" must be an object when present.`;
  const kind = value.kind;
  if (!isObject(kind) || !CARD_KINDS.includes(kind.type as CardKind["type"])) return `"kind.type" must be one of ${oneOf(CARD_KINDS)}.`;
  const supported = (effect: unknown, labels: Record<string, string>) => isObject(effect) && typeof effect.type === "string" && Object.hasOwn(labels, effect.type);
  if (kind.type === "spell" && !supported(kind.effect, SPELL_EFFECT_LABELS)) return `"kind.effect.type" must be a supported Spell effect: ${oneOf(Object.keys(SPELL_EFFECT_LABELS))}.`;
  if (kind.type === "building" && !supported(kind.effect, BUILDING_EFFECT_LABELS)) return `"kind.effect.type" must be a supported Building effect: ${oneOf(Object.keys(BUILDING_EFFECT_LABELS))}.`;
  if (kind.type === "item") {
    if (!isObject(kind.passive)) return `"kind.passive" must be an object.`;
    if (kind.active !== undefined && !supported(kind.active, ITEM_ACTIVE_LABELS)) return `"kind.active.type" must be a supported Item active effect: ${oneOf(Object.keys(ITEM_ACTIVE_LABELS))}.`;
  }
  const definition = value as CardDefinition;
  const missing = [...metadataFields(definition), ...kindFields(definition)].find((field) => typeof field.value !== "number");
  return missing ? `${missing.label} must be a number.` : null;
}

/**
 * Advanced JSON source over the same definition the form edits. Valid text replaces the edited definition; invalid
 * text stays here for fixing and never replaces the last valid definition.
 */
export function CardDraftSourceEditor({ definition, disabled, onChange, onProblem }: {
  definition: CardDefinition; disabled: boolean; onChange: (definition: CardDefinition) => void;
  onProblem: (problem: string | null) => void;
}) {
  const current = JSON.stringify(definition);
  const [synced, setSynced] = useState(current);
  const [text, setText] = useState(() => definitionSource(definition));
  const [problem, setProblem] = useState<string | null>(null);
  // The definition changed outside this editor (discarded, saved, latest version loaded): show it.
  if (synced !== current) {
    setSynced(current);
    setText(definitionSource(definition));
    setProblem(null);
  }
  useEffect(() => { onProblem(problem); }, [problem, onProblem]);
  useEffect(() => () => onProblem(null), [onProblem]);

  function edit(next: string) {
    setText(next);
    const parsed = parseDraftSource(next);
    if ("problem" in parsed) {
      setProblem(parsed.problem);
      return;
    }
    setProblem(null);
    setSynced(JSON.stringify(parsed.definition));
    onChange(parsed.definition);
  }

  function restore() {
    setText(definitionSource(definition));
    setProblem(null);
  }

  return <div className="card-draft-editor">
    <label className="workshop-field"><span>Card definition JSON</span><textarea className="card-draft-source" spellCheck={false} disabled={disabled} value={text} aria-invalid={problem !== null} onChange={(event) => edit(event.target.value)} /></label>
    {problem ? <div role="alert"><p>Source not applied: {problem} The Draft keeps its last valid definition.</p><button className="secondary-link" disabled={disabled} onClick={restore}>Restore last valid source</button></div> : null}
  </div>;
}
