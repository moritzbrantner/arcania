import type { BuffTargetPolicy, BuildingEffect, CardKind, ItemActiveEffect, Rarity, SpellEffect } from "../types";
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

const ITEM_ACTIVE_LABELS: Record<ItemActiveEffect["type"], string> = {
  healCarrier: "Heal carrier", damageTarget: "Damage target", draw: "Draw", statMarker: "Stat marker",
};

const BUILDING_EFFECT_LABELS: Record<BuildingEffect["type"], string> = {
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
    {kind.type === "building" ? <p>Building effect: <strong>{BUILDING_EFFECT_LABELS[kind.effect.type]}</strong></p> : null}
    {kind.type === "item" ? <p>Item active: <strong>{kind.active ? ITEM_ACTIVE_LABELS[kind.active.type] : "None"}</strong></p> : null}
    {mechanics.length > 0 ? <div className="workshop-fields">
      {mechanics.map((field) => <IntegerField key={field.label} field={field} disabled={disabled} onChange={onChange} />)}
      {kind.type === "spell" && kind.effect.type === "statBuff" ? <TargetPolicyField label="Effect targets" value={kind.effect.targets} disabled={disabled} onChange={(targets) => onChange(withSpellTargets(definition, targets))} /> : null}
      {kind.type === "building" && "targets" in kind.effect ? <TargetPolicyField label="Effect targets" value={kind.effect.targets} disabled={disabled} onChange={(targets) => onChange(withBuildingTargets(definition, targets))} /> : null}
      {kind.type === "item" ? <TargetPolicyField label="Item targets" value={kind.targets ?? "unitsOnly"} disabled={disabled} onChange={(targets) => onChange({ ...definition, kind: { ...kind, targets } })} /> : null}
    </div> : null}
  </div>;
}

function withSpellTargets(definition: CardDefinition, targets: BuffTargetPolicy): CardDefinition {
  const kind = definition.kind;
  if (kind.type !== "spell" || kind.effect.type !== "statBuff") return definition;
  return { ...definition, kind: { ...kind, effect: { ...kind.effect, targets } } };
}

function withBuildingTargets(definition: CardDefinition, targets: BuffTargetPolicy): CardDefinition {
  const kind = definition.kind;
  if (kind.type !== "building" || !("targets" in kind.effect)) return definition;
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
