// What happened between two views of a match, told as what the board shows.
// The rules send states, not events, so this reads the last effect that left
// the stack and what differs. Rules stay in the core: nothing here decides.
import type { Catalog, Hex, View } from "../engine";
import { elementOf, type Element } from "./cast";

export type Change = { id: number; hp: number; shield: number };
/** How an effect gets from its source to its target. */
export type Shape =
  "bolt" | "line" | "area" | "pulse" | "touch" | "push" | "pull" | "drain";
export type Beat =
  | { type: "aim"; id: number; at: Hex }
  | { type: "strike"; id: number; at: Hex; target: number; answer: boolean }
  | {
      type: "cast";
      id: number;
      at: Hex;
      shape: Shape;
      element: Element;
      good: boolean;
      /** Everybody within this many hexes of the source, or along its line. */
      reach: number;
    }
  | { type: "change"; changes: Change[]; good: boolean }
  | { type: "root"; id: number }
  | { type: "strengthen"; id: number }
  | { type: "equip"; id: number }
  | {
      type: "move";
      id: number;
      from: Hex;
      to: Hex;
      how: "walk" | "slide" | "blink";
    }
  | { type: "fall"; id: number }
  | { type: "arrive"; id: number }
  | { type: "found"; at: Hex }
  | { type: "fizzle"; at: Hex };

const same = (a: Hex, b: Hex) => a[0] === b[0] && a[1] === b[1];
const distance = (a: Hex, b: Hex) => {
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  return Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y));
};

/** Whether `next` follows `prev` by one command of the same match. */
export function follows(prev: View, next: View) {
  return (
    next.commands === prev.commands + 1 &&
    next.seed === prev.seed &&
    next.id === prev.id &&
    next.seats.length === prev.seats.length
  );
}

export function story(prev: View, next: View, catalog: Catalog): Beat[] {
  const beats: Beat[] = [];
  const before = new Map(prev.pieces.map((p) => [p.id, p.piece]));
  const after = new Map(next.pieces.map((p) => [p.id, p.piece]));
  const pending = next.stack.length > prev.stack.length && next.stack.at(-1);
  if (pending && before.has(pending.source))
    beats.push({ type: "aim", id: pending.source, at: pending.target });

  const done =
    next.stack.length < prev.stack.length ? prev.stack.at(-1) : undefined;
  const moved = new Map<number, "walk" | "slide" | "blink">();
  let good = false;
  const blow: Beat[] = [];
  if (done) {
    const { source } = done;
    const card = done.card === null ? undefined : catalog.cards[done.card];
    const failed = !next.recap.endsWith("resolved");
    const at = done.target;
    const target = prev.pieces.find((p) => same(p.piece.pos, at));
    const { activation } = done;
    if (failed) beats.push({ type: "fizzle", at });
    else if (!card && !activation && target) {
      const hurt =
        (after.get(source)?.hp ?? 0) + (after.get(source)?.shield ?? 0);
      const whole = before.get(source)!;
      beats.push({
        type: "strike",
        id: source,
        at,
        target: target.id,
        answer: hurt < whole.hp + whole.shield,
      });
    } else if (card?.kind.type === "item" && target)
      beats.push({ type: "equip", id: target.id });
    else if (card?.kind.type === "spell" || activation) {
      const effect =
        card?.kind.type === "spell" ? card.kind.effect : activation!;
      const name = card?.id ?? done.name.toLowerCase().replaceAll(" ", "-");
      const cast = (
        shape: Shape,
        element = elementOf(name),
        reach = 0,
        friendly = false,
      ) => {
        good = friendly;
        beats.push({
          type: "cast",
          id: source,
          at,
          shape,
          element,
          good: friendly,
          reach,
        });
      };
      switch (effect.type) {
        case "damage":
        case "damageTarget":
        case "hunt":
          cast("bolt");
          break;
        case "areaDamage":
          cast("area", undefined, 1);
          break;
        case "lineDamage":
        case "activatedDamageLine":
          cast("line", undefined, 3);
          break;
        case "pulse":
          cast(
            "pulse",
            effect.heal ? "nature" : undefined,
            effect.radius,
            effect.heal,
          );
          break;
        case "siphon":
          cast("drain", "blood");
          break;
        case "shift": {
          cast(effect.pull ? "pull" : "push", effect.pull ? "nature" : "wind");
          if (target) moved.set(target.id, "slide");
          break;
        }
        case "exchange":
          cast("touch", "arcane", 0, true);
          moved.set(source, "blink");
          if (target) moved.set(target.id, "blink");
          break;
        case "rooted":
          cast("bolt", /ice|frost|white/.test(name) ? "frost" : "nature");
          if (target) blow.push({ type: "root", id: target.id });
          break;
        case "heal":
        case "healCarrier":
        case "activatedHeal":
          cast("touch", "nature", 0, true);
          break;
        case "draw":
          cast("touch", "arcane", 0, true);
          break;
        case "buff":
        case "statBuff":
        case "statMarker":
          cast("touch", "light", 0, true);
          if (target) blow.push({ type: "strengthen", id: target.id });
          break;
      }
    }
  }

  const changes: Change[] = [];
  for (const [id, was] of before) {
    const now = after.get(id);
    const hp = Math.max(0, now?.hp ?? 0) - was.hp;
    const shield = (now?.shield ?? 0) - was.shield;
    // An aura that comes and goes changes a Unit without a blow.
    if (hp || shield) changes.push({ id, hp, shield });
  }
  if (changes.length)
    beats.push({
      type: "change",
      changes,
      good: good || changes.every((c) => c.hp + c.shield > 0),
    });
  beats.push(...blow.filter((b) => b.type !== "root" || after.has(b.id)));
  for (const id of before.keys())
    if (!after.has(id)) beats.push({ type: "fall", id });
  for (const [id, was] of before) {
    const now = after.get(id);
    if (now && !same(was.pos, now.pos))
      beats.push({
        type: "move",
        id,
        from: was.pos,
        to: now.pos,
        how: moved.get(id) ?? "walk",
      });
  }
  for (const id of after.keys())
    if (!before.has(id)) beats.push({ type: "arrive", id });
  for (const b of next.buildings)
    if (!prev.buildings.some((o) => same(o.pos, b.pos)))
      beats.push({ type: "found", at: b.pos });
  for (const s of next.sites)
    if (!prev.sites.some((o) => same(o.pos, s.pos) && o.card === s.card))
      beats.push({ type: "found", at: s.pos });
  return beats;
}

/** Pieces that a cast from `from` passes or reaches, nearest first. */
export function reached(view: View, from: Hex, reach: number) {
  return view.pieces
    .filter((p) => distance(p.piece.pos, from) <= reach)
    .sort((a, b) => distance(a.piece.pos, from) - distance(b.piece.pos, from))
    .map((p) => p.id);
}
