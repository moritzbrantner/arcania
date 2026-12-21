import type { BuffTargetPolicy, CardKind, Rarity, SpellEffect } from "../types";
import type { CardDefinition } from "../types/cardWorkshop";

const RARITIES: { value: Rarity; label: string }[] = [
  { value: "basic", label: "Basic" }, { value: "advanced", label: "Advanced" }, { value: "rare", label: "Rare" },
];

const TARGET_POLICIES: { value: BuffTargetPolicy; label: string }[] = [
  { value: "unitsOnly", label: "Units only" }, { value: "heroesOnly", label: "Heroes only" }, { value: "unitsAndHeroes", label: "Units and Heroes" },
];

const SPELL_EFFECT_LABELS: Record<SpellEffect["type"], string> = {
  heal: "Heal", buff: "Buff", statBuff: "Stat buff", damage: "Damage", draw: "Draw", areaDamage: "Area damage", lineDamage: "Line damage",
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
    default: return [];
  }
}

function spellEffectFields(effect: SpellEffect, withEffect: (effect: SpellEffect) => CardDefinition): NumericField[] {
  switch (effect.type) {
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
  }
}

/** Problems that prevent sending the edited definition at all; the core reports everything else after saving. */
export function draftInputProblems(definition: CardDefinition): string[] {
  return [...metadataFields(definition), ...kindFields(definition)]
    .filter(({ value, range }) => !Number.isInteger(value) || value < range.min || value > range.max)
    .map(({ label, range }) => `${label} must be a whole number from ${range.min} to ${range.max}.`);
}

export function CardDraftEditor({ definition, disabled, onChange }: {
  definition: CardDefinition; disabled: boolean; onChange: (definition: CardDefinition) => void;
}) {
  const kind = definition.kind;
  const mechanics = kindFields(definition);
  return <div className="card-draft-editor">
    <label className="workshop-field"><span>Card name</span><input disabled={disabled} value={definition.name} onChange={(event) => onChange({ ...definition, name: event.target.value })} /></label>
    <div className="workshop-fields">
      <label className="workshop-field"><span>Rarity</span><select disabled={disabled} value={definition.rarity} onChange={(event) => onChange({ ...definition, rarity: event.target.value as Rarity })}>{RARITIES.map((rarity) => <option key={rarity.value} value={rarity.value}>{rarity.label}</option>)}</select></label>
      {metadataFields(definition).map((field) => <IntegerField key={field.label} field={field} disabled={disabled} onChange={onChange} />)}
    </div>
    {kind.type === "spell" ? <p>Spell effect: <strong>{SPELL_EFFECT_LABELS[kind.effect.type]}</strong></p> : null}
    {mechanics.length > 0 ? <div className="workshop-fields">
      {mechanics.map((field) => <IntegerField key={field.label} field={field} disabled={disabled} onChange={onChange} />)}
      {kind.type === "spell" && kind.effect.type === "statBuff" ? <TargetPolicyField label="Effect targets" value={kind.effect.targets} disabled={disabled} onChange={(targets) => onChange(withSpellTargets(definition, targets))} /> : null}
    </div> : null}
  </div>;
}

function withSpellTargets(definition: CardDefinition, targets: BuffTargetPolicy): CardDefinition {
  const kind = definition.kind;
  if (kind.type !== "spell" || kind.effect.type !== "statBuff") return definition;
  return { ...definition, kind: { ...kind, effect: { ...kind.effect, targets } } };
}

function IntegerField({ field, disabled, onChange }: { field: NumericField; disabled: boolean; onChange: (definition: CardDefinition) => void }) {
  const { label, value, range, set } = field;
  return <label className="workshop-field"><span>{label}</span><input type="number" step={1} min={range.min} max={range.max} disabled={disabled} value={Number.isNaN(value) ? "" : value} onChange={(event) => onChange(set(event.target.valueAsNumber))} /></label>;
}

function TargetPolicyField({ label, value, disabled, onChange }: {
  label: string; value: BuffTargetPolicy; disabled: boolean; onChange: (value: BuffTargetPolicy) => void;
}) {
  return <label className="workshop-field"><span>{label}</span><select disabled={disabled} value={value} onChange={(event) => onChange(event.target.value as BuffTargetPolicy)}>{TARGET_POLICIES.map((policy) => <option key={policy.value} value={policy.value}>{policy.label}</option>)}</select></label>;
}
