// The whole board: it follows the match's views, puts what happened between
// them into an order one can watch, and moves everything.
import { Group, Vector3 } from "three";
import type { Card, Catalog, Hex, View } from "../engine";
import { heroes, lookOf, type Element } from "./cast";
import { Effects, colourOf } from "./effects";
import type { Kit } from "./kit";
import { Miniature } from "./miniature";
import { sides } from "./palette";
import { follows, reached, story, type Beat } from "./story";
import { Terrace, spot } from "./terrace";

export type Pose = {
  v: View;
  catalog: Catalog;
  selected: Hex | undefined;
  targets: Hex[];
};
const same = (a: Hex, b: Hex) => a[0] === b[0] && a[1] === b[1];
const chest = 0.42;

export class Stage {
  readonly root = new Group();
  private terrace: Terrace;
  private effects: Effects;
  private figures = new Map<number, Miniature>();
  private leaving: Miniature[] = [];
  private view: View;
  /** The Cards that are Mana Wells. */
  private wells: Set<number>;
  private time = 0;
  /** What still has to happen, by when. */
  private queue: { at: number; run: () => void }[] = [];
  /** Until when the last thing that was told keeps the eye. */
  private free = 0;
  private breath = 0;
  /** Without motion everything is where it ends, at once. */
  constructor(
    private kit: Kit,
    pose: Pose,
    private still: boolean,
  ) {
    const { v, catalog } = pose;
    this.view = v;
    this.wells = new Set(
      catalog.cards.flatMap(({ kind }, i) =>
        kind.type === "building" && kind.effect.type === "turnStartMana"
          ? [i]
          : [],
      ),
    );
    this.terrace = new Terrace(kit, v.hexes, v.radius);
    this.effects = new Effects(kit);
    this.root.add(this.terrace.root, this.effects.root);
    this.settle(pose);
    this.dress(pose, false);
  }
  fits(v: View) {
    return (
      v.radius === this.view.radius &&
      v.seed === this.view.seed &&
      v.id === this.view.id
    );
  }
  private look(v: View, catalog: Catalog, id: number) {
    const { piece } = v.pieces.find((p) => p.id === id)!;
    return piece.unit === null
      ? heroes[v.seats[piece.owner].hero]
      : lookOf(catalog.cards[piece.unit]);
  }
  private figure(v: View, catalog: Catalog, id: number) {
    const { piece } = v.pieces.find((p) => p.id === id)!;
    const made = new Miniature(
      this.kit,
      this.look(v, catalog, id),
      sides[piece.owner],
      piece.owner % 2,
      id + piece.owner,
    );
    made.place(spot(piece.pos));
    this.figures.set(id, made);
    this.root.add(made.root);
    return made;
  }
  /** Everybody where the view has them, without a story. */
  private settle({ v, catalog }: Pose) {
    this.queue = [];
    this.free = this.time;
    for (const f of this.leaving) f.dispose();
    this.leaving = [];
    for (const [id, figure] of this.figures) {
      const now = v.pieces.find((p) => p.id === id);
      if (now && figure.look === this.look(v, catalog, id)) {
        figure.place(spot(now.piece.pos));
        figure.root.visible = true;
        continue;
      }
      figure.dispose();
      this.figures.delete(id);
    }
    for (const { id } of v.pieces)
      if (!this.figures.has(id)) this.figure(v, catalog, id);
  }
  /** Lights, rings and buildings: these never wait. */
  private dress({ v, catalog, selected, targets }: Pose, fresh: boolean) {
    const at = (pos: Hex) => v.pieces.find((p) => same(p.piece.pos, pos));
    for (const pos of v.hexes)
      this.terrace.light(
        pos,
        targets.some((t) => same(t, pos))
          ? "target"
          : selected && same(selected, pos)
            ? "chosen"
            : v.stack.some((t) => same(t.target, pos))
              ? "pending"
              : "plain",
      );
    this.terrace.aim(targets);
    this.terrace.build(
      v.buildings.map((b) => ({
        pos: b.pos,
        card: catalog.cards[b.card] as Card,
        used: b.used,
        taken: at(b.pos)?.piece.owner,
      })),
      this.time,
      fresh && !this.still,
    );
    this.terrace.muster(v.sites.map((s) => ({ ...s, taken: !!at(s.pos) })));
    this.terrace.drop(v.drops.map((d) => d.pos));
    const able = new Set(
      v.choices.flatMap(({ intent }) => {
        if (typeof intent === "string") return [];
        if ("Move" in intent) return [intent.Move];
        if ("Attack" in intent) return [intent.Attack];
        if ("Use" in intent) return [intent.Use[0]];
        return "Building" in intent ? [intent.Building] : [];
      }),
    );
    const mine = v.choices.length > 0;
    for (const { id, piece } of v.pieces)
      this.figures.get(id)?.set({
        life: Math.max(0.02, Math.min(1, piece.hp / Math.max(1, piece.max))),
        shield: piece.shield,
        rooted: piece.rooted > 0,
        ready: mine ? able.has(id) : piece.owner === v.active && piece.ap > 0,
        spent: piece.owner === v.active && piece.ap === 0,
        chosen: !!selected && same(selected, piece.pos),
      });
  }
  show(pose: Pose) {
    const { v, catalog } = pose;
    const prev = this.view;
    if (v !== prev) {
      this.view = v;
      if (this.still || !follows(prev, v)) this.settle(pose);
      else this.tell(story(prev, v, catalog), prev, pose);
    }
    this.dress(pose, v !== prev);
  }
  private after(at: number, run: () => void) {
    this.queue.push({ at, run });
    this.queue.sort((a, b) => a.at - b.at);
  }
  private tell(beats: Beat[], prev: View, { v, catalog }: Pose) {
    if (!beats.length) return;
    // Bots decide faster than swords swing: a backlog is told quicker.
    const late = Math.max(0, this.free - this.time);
    const speed = late > 1.2 ? 1.9 : late > 0.4 ? 1.35 : 1;
    let at = Math.max(this.time, this.free - 0.12);
    const heart = (id: number) => {
      const out = new Vector3();
      return this.figures.get(id)?.heart(out) ?? out;
    };
    const say = (delay: number, run: () => void) => this.after(at + delay, run);
    let blow = 0;
    let end = 0.1;
    for (const beat of beats)
      switch (beat.type) {
        case "aim":
          say(0, () => {
            this.figures.get(beat.id)?.face(spot(beat.at), 1.1);
          });
          break;
        case "fizzle":
          say(0, () =>
            this.effects.burst(spot(beat.at, 0.25), {
              shape: "puff",
              colour: 0x9aa8ac,
              count: 7,
              size: 0.26,
              grow: 0.5,
              speed: 0.5,
              body: 0.5,
              life: 0.6,
            }),
          );
          end = 0.35;
          break;
        case "strike": {
          const from = this.figures.get(beat.id);
          const to = this.figures.get(beat.target);
          if (!from || !to) break;
          const ranged =
            !!from.look.shot &&
            !!prev.pieces.find((p) => p.id === beat.id)?.piece.ranged;
          const swing = this.length(from, speed);
          const far = from.root.position.distanceTo(to.root.position);
          const flight = ranged ? Math.max(0.12, far / 7) : 0;
          blow = swing + flight;
          say(0, () => {
            from.face(to.root.position, 1.2);
            from.act("strike", speed);
            if (!from.look.creature && from.look.strike === "cast")
              this.gather(heart(beat.id), from.look.element);
          });
          if (ranged)
            say(swing, () => {
              const aim = heart(beat.id);
              aim.y += 0.12;
              this.effects.fly(
                aim,
                heart(beat.target),
                from.look.element,
                from.look.shot,
              );
            });
          say(blow, () => {
            this.effects.hit(from.look.element, heart(beat.target));
            to.face(from.root.position, 0.9);
          });
          if (beat.answer) {
            const back = this.length(to, speed * 1.15);
            say(blow + 0.08, () => to.act("strike", speed * 1.15));
            say(blow + 0.08 + back, () => {
              const shot = to.look.shot && far > 1.2;
              if (shot)
                this.effects.fly(
                  heart(beat.target),
                  heart(beat.id),
                  to.look.element,
                  to.look.shot,
                  12,
                );
              this.effects.hit(to.look.element, heart(beat.id), 0.85);
            });
            end = blow + 0.08 + back + 0.35;
          } else end = blow + 0.45;
          break;
        }
        case "cast":
          blow = this.cast(beat, prev, v, say, heart, speed);
          end = blow + 0.45;
          break;
        case "root":
          say(blow, () => this.effects.wave(0x9fe060, heart(beat.id), 0.7));
          break;
        case "strengthen":
          say(blow, () => {
            const to = heart(beat.id);
            this.effects.column(0xffd880, to);
            this.effects.burst(to.setY(0.15), {
              shape: "streak",
              colour: 0xffe9a8,
              count: 12,
              size: 0.3,
              speed: 0.15,
              up: 1.6,
              spread: 0.3,
              life: 0.7,
            });
          });
          end = Math.max(end, blow + 0.5);
          break;
        case "equip":
          say(0, () => {
            const to = heart(beat.id);
            this.effects.column(0xffc860, to, 0.9, 0.3);
            this.effects.hit("light", to, 0.8);
          });
          end = 0.45;
          break;
        case "change": {
          const answered = beats.some((b) => b.type === "strike" && b.answer);
          const striker = beats.find((b) => b.type === "strike");
          for (const change of beat.changes) {
            const own = striker?.type === "strike" && striker.id === change.id;
            const when = blow + (own && answered ? 0.4 / speed : 0);
            say(when, () => {
              const f = this.figures.get(change.id);
              const to = f?.heart(new Vector3());
              if (!f || !to) return;
              const lost = Math.min(0, change.hp) + Math.min(0, change.shield);
              if (lost) {
                f.struck();
                if (v.pieces.some((p) => p.id === change.id)) f.act("hurt", 1);
                this.effects.number(
                  lost,
                  to,
                  change.hp < 0 ? "#ffc2ae" : "#c4e8ff",
                );
                if (change.shield < 0)
                  this.effects.burst(to, {
                    shape: "shard",
                    colour: 0x9fdcff,
                    count: 9,
                    size: 0.14,
                    speed: 1.6,
                    up: 1,
                    weight: 3,
                    spin: 6,
                    life: 0.5,
                  });
              }
              if (change.hp > 0) {
                this.effects.number(change.hp, to, "#a6f27c");
                this.effects.burst(to, {
                  shape: "plus",
                  colour: 0xa8f088,
                  count: 8,
                  size: 0.13,
                  speed: 0.35,
                  up: 0.9,
                  spread: 0.3,
                  life: 0.9,
                });
                this.effects.burst(to, {
                  shape: "leaf",
                  colour: 0xc8f0a0,
                  count: 6,
                  size: 0.11,
                  speed: 0.5,
                  up: 0.8,
                  spin: 3,
                  spread: 0.3,
                  body: 0.6,
                  life: 0.9,
                });
              }
              if (change.shield > 0) {
                this.effects.number(change.shield, to, "#9fd8ff");
                this.effects.wave(0x7fd0ff, to, 0.6);
              }
            });
          }
          end = Math.max(end, blow + 0.3);
          break;
        }
        case "move": {
          const figure = this.figures.get(beat.id);
          if (!figure) break;
          const struck = beats.some((b) => b.type === "strike");
          const when = beat.how === "walk" ? (struck ? end - 0.1 : 0) : blow;
          say(when, () => {
            const seconds = figure.travel(spot(beat.to), beat.how, speed);
            if (beat.how === "blink") {
              this.effects.hit("arcane", spot(beat.from, chest));
              this.after(this.time + seconds / 2, () =>
                this.effects.hit("arcane", spot(beat.to, chest)),
              );
            }
          });
          const far = spot(beat.from).distanceTo(spot(beat.to));
          end = Math.max(
            end,
            when + (beat.how === "walk" ? 0.2 + 0.36 * far : 0.4) / speed,
          );
          break;
        }
        case "fall": {
          const figure = this.figures.get(beat.id);
          if (!figure) break;
          this.figures.delete(beat.id);
          this.leaving.push(figure);
          say(blow + 0.02, () => {
            figure.act("death", speed);
          });
          break;
        }
        case "arrive": {
          const figure = this.figure(v, catalog, beat.id);
          figure.root.visible = false;
          say(0, () => {
            const to = figure.root.position;
            figure.root.visible = true;
            figure.arrive();
            const colour =
              sides[v.pieces.find((p) => p.id === beat.id)!.piece.owner].light;
            this.effects.column(colour, to, 0.9, 0.42);
            this.effects.wave(colour, to, 0.8);
          });
          say(0.33, () =>
            this.effects.burst(figure.root.position.clone().setY(0.06), {
              shape: "puff",
              colour: 0xb8b4a4,
              count: 9,
              size: 0.2,
              grow: 0.5,
              speed: 1.1,
              up: 0.15,
              body: 0.45,
              spread: 0.3,
              life: 0.5,
            }),
          );
          end = Math.max(end, 0.5);
          break;
        }
        case "found":
          say(0, () => {
            this.effects.wave(0xffd890, spot(beat.at), 0.9);
            this.effects.hit("stone", spot(beat.at, 0.1), 0.9);
          });
          end = Math.max(end, 0.4);
          break;
      }
    if (v.winner !== null && prev.winner === null)
      for (const { id, piece } of v.pieces)
        if (piece.owner % 2 === v.winner)
          say(end + 0.3 + (id % 5) * 0.09, () => {
            this.figures.get(id)?.act("cheer");
          });
    this.free = at + end;
  }
  /** When this figure's blow lands. */
  private length(figure: Miniature, speed: number) {
    return figure.when("strike") / speed;
  }
  private gather(at: Vector3, element: Element) {
    this.effects.burst(at, {
      shape: "dot",
      colour: colourOf(element),
      count: 10,
      size: 0.16,
      speed: 0.7,
      up: 0.7,
      life: 0.4,
      drag: 3,
      pull: at.clone().setY(at.y + 0.25),
    });
  }
  private cast(
    beat: Extract<Beat, { type: "cast" }>,
    prev: View,
    v: View,
    say: (delay: number, run: () => void) => void,
    heart: (id: number) => Vector3,
    speed: number,
  ) {
    const caster = this.figures.get(beat.id);
    if (!caster) return 0;
    const { shape, element } = beat;
    const wide = shape === "pulse" || shape === "touch";
    const wind = (wide ? 0.42 : 0.3) / speed;
    const goal = spot(beat.at);
    const colour = colourOf(element);
    say(0, () => {
      if (!wide) caster.face(goal, 1);
      caster.act(wide ? "cast.raise" : "cast.push", speed);
      this.gather(heart(beat.id), element);
    });
    const target = () => {
      const hit = prev.pieces.find((p) => same(p.piece.pos, beat.at));
      return hit && this.figures.get(hit.id)
        ? heart(hit.id)
        : spot(beat.at, chest);
    };
    const far = caster.root.position.distanceTo(goal);
    const flight = Math.max(0.12, far / 6.5);
    switch (shape) {
      case "bolt":
      case "area": {
        const fast = element === "storm";
        const lands = wind + (fast ? 0.03 : flight);
        say(wind, () => {
          if (fast) {
            this.effects.beam(colour, heart(beat.id), target(), {
              seconds: 0.34,
              wide: 0.05,
              crooked: 0.3,
            });
            this.effects.beam(0xffffff, heart(beat.id), target(), {
              seconds: 0.2,
              wide: 0.025,
              crooked: 0.2,
            });
          } else
            this.effects.fly(
              heart(beat.id),
              target(),
              element,
              element === "arrow"
                ? "arrow"
                : element === "stone"
                  ? "boulder"
                  : "orb",
              6.5,
            );
        });
        say(lands, () => {
          this.effects.hit(element, target(), shape === "area" ? 1.5 : 1);
          if (shape === "area") this.effects.wave(colour, goal, 1.55, 0.6);
        });
        return lands;
      }
      case "line": {
        const from = caster.root.position.clone();
        const way = goal.clone().sub(from);
        const last = from
          .clone()
          .addScaledVector(way.normalize(), Math.max(beat.reach, far))
          .setY(chest);
        say(wind, () => {
          this.effects.beam(colour, heart(beat.id), last, {
            seconds: 0.5,
            wide: 0.16,
            crooked: element === "storm" ? 0.26 : 0,
          });
          this.effects.beam(0xffffff, heart(beat.id), last, {
            seconds: 0.35,
            wide: 0.06,
          });
          this.effects.hit(element, last, 0.6);
        });
        const now = new Map(v.pieces.map((p) => [p.id, p.piece]));
        for (const { id, piece } of prev.pieces)
          if ((now.get(id)?.hp ?? 0) < piece.hp)
            say(wind + 0.06, () => this.effects.hit(element, heart(id)));
        return wind + 0.06;
      }
      case "pulse": {
        say(wind, () => {
          this.effects.wave(colour, heart(beat.id), beat.reach + 0.55, 0.7);
          this.effects.wave(0xffffff, heart(beat.id), beat.reach + 0.3, 0.55);
          this.effects.hit(element, heart(beat.id), 1.1);
        });
        for (const id of reached(
          prev,
          prev.pieces.find((p) => p.id === beat.id)!.piece.pos,
          beat.reach,
        )) {
          const other = prev.pieces.find((p) => p.id === id)!.piece;
          const own = prev.pieces.find((p) => p.id === beat.id)!.piece;
          if (
            id !== beat.id &&
            (other.owner % 2 === own.owner % 2) === beat.good
          )
            say(wind + 0.22, () => this.effects.hit(element, heart(id), 0.8));
        }
        return wind + 0.22;
      }
      case "push":
      case "pull":
        say(wind, () => {
          const [a, b] = [heart(beat.id), target()];
          if (shape === "push") {
            this.effects.fly(a, b, "wind", "orb", 9);
            this.effects.wave(colour, a, 0.8, 0.4);
          } else {
            this.effects.beam(0xb8e070, a, b, { seconds: 0.55, wide: 0.06 });
            this.effects.drift(b, a, 0xc8f090, "leaf");
          }
        });
        say(wind + 0.14, () =>
          this.effects.hit(shape === "push" ? "wind" : "nature", target()),
        );
        return wind + 0.14;
      case "drain":
        say(wind, () => {
          this.effects.beam(colour, heart(beat.id), target(), {
            seconds: 0.6,
            wide: 0.05,
          });
          this.effects.hit("blood", target());
          this.effects.drift(target(), heart(beat.id), 0xff6a84, "drop");
        });
        return wind + 0.05;
      case "touch":
        say(wind, () => {
          const [a, b] = [heart(beat.id), target()];
          if (a.distanceTo(b) > 0.3) this.effects.drift(a, b, colour, "star");
          this.effects.column(colour, goal, 0.9);
        });
        say(wind + 0.2, () => this.effects.hit(element, target(), 0.8));
        return wind + 0.2;
    }
  }
  /** Whether anything but breathing goes on. */
  get busy() {
    return (
      this.queue.length > 0 ||
      this.leaving.length > 0 ||
      this.time < this.free + 0.6 ||
      this.effects.busy
    );
  }
  /** Motes over the wells, and fireflies as in the painted gorge. */
  private air(dt: number) {
    this.breath -= dt;
    if (this.still || this.breath > 0) return;
    this.breath = 0.16;
    const { buildings, radius } = this.view;
    const well = buildings[Math.floor(Math.random() * buildings.length)];
    if (well && this.wells.has(well.card))
      this.effects.burst(spot(well.pos, 0.08), {
        shape: "dot",
        colour: 0x7ff0ff,
        count: 1,
        size: 0.09,
        speed: 0.05,
        up: 0.45,
        spread: 0.33,
        life: 1.5,
        drag: 0,
        calm: true,
      });
    const angle = Math.random() * Math.PI * 2;
    const far = radius * (0.7 + Math.random() * 0.5);
    this.effects.burst(
      new Vector3(
        Math.cos(angle) * far,
        0.2 + Math.random() * 0.6,
        Math.sin(angle) * far * 0.9,
      ),
      {
        shape: "dot",
        colour: 0xffa844,
        count: 1,
        size: 0.085,
        speed: 0.16,
        up: 0.1,
        life: 3,
        drag: 0,
        calm: true,
      },
    );
  }
  update(dt: number) {
    this.time += dt;
    this.air(dt);
    while (this.queue.length && this.queue[0].at <= this.time)
      this.queue.shift()!.run();
    this.terrace.update(dt, this.time);
    for (const f of this.figures.values()) f.update(dt, this.time);
    for (const f of [...this.leaving]) {
      f.update(dt, this.time);
      if (!f.gone) continue;
      this.leaving.splice(this.leaving.indexOf(f), 1);
      f.dispose();
    }
    this.effects.update(dt);
  }
  dispose() {
    for (const f of [...this.figures.values(), ...this.leaving]) f.dispose();
    this.terrace.dispose();
    this.effects.dispose();
  }
}
