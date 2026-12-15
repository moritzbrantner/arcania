import type { Hero } from "./engine";

export function killBonus(hero: Hero) {
  if (!hero.kill_mana) return "";
  return `+${hero.kill_mana} Mana per Unit kill${hero.counter_reward ? "" : " on attack only"}`;
}

const arrivals = {
  scorch: "Burn adjacent enemies",
  mend: "Heal adjacent allies",
  bind: "Root adjacent enemies",
  guard: "Shield adjacent allies",
  supply: "Draw 1",
};
const conditions = {
  isolated: "isolated",
  flanked: "flanked",
  onBuilding: "on a Building",
  wounded: "wounded",
  rooted: "Rooted",
};
type Bonus = { attack: number; armor: number; maxAp: number };
type Active =
  | { type: "draw" | "healCarrier" | "damageTarget"; amount: number }
  | ({ type: "statMarker" } & Bonus);
export type Kind =
  | {
      type: "unit";
      attack: number;
      armor: number;
      maxAp: number;
      ranged?: boolean;
      arrival?: keyof typeof arrivals | null;
      muster?: { turns: number; space: number } | null;
    }
  | { type: "item"; passive: Bonus; active: Active | null }
  | {
      type: "building";
      effect:
        | {
            type: "turnStartMana" | "activatedDamageLine" | "activatedHeal";
            amount: number;
          }
        | ({ type: "auraStatBonus" } & Bonus);
    }
  | {
      type: "spell";
      effect:
        | {
            type: "damage" | "heal" | "draw" | "lineDamage" | "areaDamage";
            amount: number;
          }
        | { type: "rooted"; phases: number }
        | { type: "shift"; pull: boolean; amount: number }
        | { type: "exchange"; shield: number }
        | { type: "siphon"; amount: number }
        | {
            type: "hunt";
            condition: keyof typeof conditions;
            amount: number;
            bonus: number;
          }
        | { type: "pulse"; radius: number; amount: number; heal: boolean }
        | ({ type: "buff" | "statBuff"; targets?: string } & Bonus);
    };
function bonus(s: Bonus, shield = false) {
  return [
    s.attack && "+" + s.attack + " attack",
    s.armor && "+" + s.armor + (shield ? " armor or shield" : " armor"),
    s.maxAp && "+" + s.maxAp + " AP",
  ]
    .filter(Boolean)
    .join(", ");
}
export type Activation =
  Active | { type: "activatedHeal" | "activatedDamageLine"; amount: number };
export function ability(a: Activation) {
  switch (a.type) {
    case "activatedHeal":
      return "Heal an ally for " + a.amount;
    case "activatedDamageLine":
      return "Deal " + a.amount + " damage down a line";
    case "draw":
      return "Draw " + a.amount;
    case "healCarrier":
      return "Heal Carrier " + a.amount;
    case "damageTarget":
      return "Deal " + a.amount + " damage";
    case "statMarker":
      return bonus(a, true) + " marker";
  }
}
export function brief({
  kind: k,
  summonOrigin,
}: {
  kind: Kind;
  summonOrigin?: boolean;
}): string {
  if (summonOrigin) return "Occupy to summon nearby · +1 attack aura.";
  switch (k.type) {
    case "unit":
      return [
        k.attack + " attack · " + k.armor + " armor\n" + k.maxAp + " AP",
        k.ranged && "Range 2",
        k.muster
          ? "Muster " + k.muster.turns
          : k.arrival && arrivals[k.arrival],
      ]
        .filter(Boolean)
        .join(" · ");
    case "item":
      return [bonus(k.passive), k.active && "1 AP: " + ability(k.active)]
        .filter(Boolean)
        .join(" · ");
    case "building": {
      const e = k.effect;
      switch (e.type) {
        case "turnStartMana":
          return "Occupy for +" + e.amount + " Mana next turn.";
        case "activatedDamageLine":
          return "1 AP: Deal " + e.amount + " damage down a line.";
        case "activatedHeal":
          return "1 AP: Heal an ally for " + e.amount + ".";
        case "auraStatBonus":
          return "Nearby allied Units gain " + bonus(e) + ".";
      }
    }
    case "spell": {
      const e = k.effect;
      switch (e.type) {
        case "rooted":
          return (
            "Root for " +
            e.phases +
            " Movement phase" +
            (e.phases === 1 ? "." : "s.")
          );
        case "shift":
          return (
            (e.pull ? "Pull" : "Push") +
            " an enemy 1 Hex" +
            (e.amount ? " · Deal " + e.amount : "")
          );
        case "exchange":
          return (
            "Swap with your Unit" +
            (e.shield ? " · +" + e.shield + " shield" : "")
          );
        case "siphon":
          return "Drain up to " + e.amount + " from an enemy.";
        case "hunt":
          return (
            "Deal " +
            e.amount +
            " · +" +
            e.bonus +
            " if " +
            conditions[e.condition]
          );
        case "pulse":
          return (
            (e.heal ? "Heal allies " : "Hit enemies for ") +
            e.amount +
            " within " +
            e.radius +
            " of your Hero."
          );
        case "draw":
          return "Draw " + e.amount + (e.amount === 1 ? " Card." : " Cards.");
        case "heal":
          return "Heal an ally for " + e.amount + ".";
        case "damage":
          return "Deal " + e.amount + " damage to an enemy.";
        case "areaDamage":
          return (
            "Deal " + e.amount + " damage to a target and adjacent enemies."
          );
        case "lineDamage":
          return "Deal " + e.amount + " damage to enemies in a line.";
        case "buff":
        case "statBuff":
          return bonus(e, e.targets === "unitsAndHeroes");
      }
    }
  }
}
