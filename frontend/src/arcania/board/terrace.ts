// The ground of the board: hexes, the terrace's edge over the gorge, wells,
// Buildings, summons in the making and Items left behind.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  type ShaderMaterial,
} from "three";
import type { Card, Hex } from "../engine";
import { siteOf } from "./cast";
import { lettering } from "./effects";
import { paint, type Kit } from "./kit";
import { finish, light, painted, type Finish } from "./paint";
import { sides, type Palette } from "./palette";

const row = Math.sqrt(3) / 2;
export const spot = ([x, y]: Hex, height = 0) =>
  new Vector3(x + y / 2, height, y * row);
const directions: Hex[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];
const key = (pos: Hex) => pos.join();
/** The same hex always looks the same. */
function chance([x, y]: Hex, salt = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

// The rules know one kind of hex, so the four faces are only looks: worn
// paving in the middle, moss and meadow towards the edge, six old seals.
const faces = 4;
function faceOf(pos: Hex, radius: number) {
  const far = Math.max(
    Math.abs(pos[0]),
    Math.abs(pos[1]),
    Math.abs(pos[0] + pos[1]),
  );
  const straight = !pos[0] || !pos[1] || !(pos[0] + pos[1]);
  if (!far || (straight && far === radius - 1)) return 3;
  const wild = far / radius + (chance(pos) - 0.5) * 0.7;
  if (wild > 0.95) return 2;
  return wild > 0.55 ? 1 : 0;
}

export type Look = "plain" | "target" | "chosen" | "pending";
const tints: Record<Look, Color> = {
  plain: new Color(0.95, 0.95, 0.95),
  target: new Color(2.1, 1.5, 0.62),
  chosen: new Color(0.9, 1.9, 1.95),
  pending: new Color(2.1, 0.75, 0.5),
};

type Standing = {
  group: Group;
  finish: Finish;
  since: number;
  used: boolean;
  /** Wells: what floats over them, and what makes room for a figure. */
  gems?: Mesh[];
  heart?: Mesh;
  sign?: Sprite;
  room: number;
  taken?: number;
};
type Making = { group: Group; glass: Mesh; ring: Finish; taken: boolean };

export class Terrace {
  readonly root = new Group();
  private tops: InstancedMesh[] = [];
  private index = new Map<string, [number, number]>();
  private looks = new Map<string, Look>();
  private marks: InstancedMesh<BufferGeometry, ShaderMaterial>;
  private buildings = new Map<string, Standing>();
  private sites = new Map<string, Making>();
  private drops = new Map<string, Mesh>();
  private lamps = finish();
  private owned: { dispose(): void }[] = [];
  constructor(
    private kit: Kit,
    hexes: Hex[],
    radius: number,
  ) {
    const stone = finish();
    const known = new Set(hexes.map(key));
    const block = paint(
      kit,
      ["hex"],
      [{ stone: 0x5d777a, trim: 0x9c7c40, dark: 0x1a2a30 }],
    );
    const { sidesOnly, top } = split(block);
    const material = this.own(painted(kit.tone.places, stone));
    const at = new Matrix4();
    const quaternion = new Quaternion();
    const one = new Vector3(1, 1, 1);
    const up = new Vector3(0, 1, 0);
    const wall = new InstancedMesh(this.own(sidesOnly), material, hexes.length);
    const lots: Hex[][] = Array.from({ length: faces }, () => []);
    hexes.forEach((pos, i) => {
      wall.setMatrixAt(i, at.makeTranslation(spot(pos)));
      lots[faceOf(pos, radius)].push(pos);
    });
    wall.receiveShadow = true;
    this.root.add(wall);
    lots.forEach((lot, face) => {
      const mesh = new InstancedMesh(
        this.own(cover(top, face)),
        this.own(
          new MeshStandardMaterial({
            map: kit.ground,
            roughness: 0.8,
            metalness: 0,
          }),
        ),
        Math.max(1, lot.length),
      );
      mesh.count = lot.length;
      lot.forEach((pos, i) => {
        quaternion.setFromAxisAngle(
          up,
          (Math.floor(chance(pos, 5) * 6) * Math.PI) / 3,
        );
        mesh.setMatrixAt(i, at.compose(spot(pos), quaternion, one));
        mesh.setColorAt(i, tints.plain);
        this.index.set(key(pos), [face, i]);
      });
      mesh.receiveShadow = true;
      this.tops.push(mesh);
      this.root.add(mesh);
    });
    this.edge(hexes, known, material);
    this.surroundings(radius);
    const ring = new RingGeometry(0.4, 0.55, 6, 2, Math.PI / 6).rotateX(
      -Math.PI / 2,
    );
    ring.setAttribute(
      "strength",
      new BufferAttribute(
        Float32Array.from(
          { length: 21 },
          (_, i) => [0, 1, 0.5][Math.floor(i / 7)],
        ),
        1,
      ),
    );
    this.marks = new InstancedMesh(
      this.own(ring),
      this.own(light(0xffd460)),
      hexes.length,
    );
    this.marks.count = 0;
    this.marks.renderOrder = 1;
    this.marks.frustumCulled = false;
    this.root.add(this.marks);
  }
  private own<T extends { dispose(): void }>(thing: T) {
    this.owned.push(thing);
    return thing;
  }
  /** The cliff under every side of a hex that has no neighbour. */
  private edge(
    hexes: Hex[],
    known: Set<string>,
    material: MeshStandardMaterial,
  ) {
    const colours = {
      stone: 0x51686c,
      trim: 0x8f7440,
      moss: 0x54803c,
      wood: 0x4a4030,
    };
    const kinds = ["rim.plain", "rim.ivy", "rim.ledge"];
    const lots: Matrix4[][] = kinds.map(() => []);
    for (const pos of hexes)
      for (const [k, d] of directions.entries()) {
        const out = spot(d);
        // Whoever looks from the front never sees the far side's cliffs.
        if (known.has(key([pos[0] + d[0], pos[1] + d[1]])) || out.z < -0.1)
          continue;
        const roll = chance(pos, k + 11);
        lots[roll < 0.42 ? 0 : roll < 0.84 ? 1 : 2].push(
          new Matrix4()
            .makeRotationY(Math.atan2(out.x, out.z))
            .setPosition(spot(pos).addScaledVector(out, 0.5)),
        );
      }
    lots.forEach((lot, i) => {
      if (!lot.length) return;
      const mesh = new InstancedMesh(
        this.own(mist(paint(this.kit, [kinds[i]], [colours]))),
        material,
        lot.length,
      );
      lot.forEach((m, k) => mesh.setMatrixAt(k, m));
      this.root.add(mesh);
    });
  }
  /** What of the painted temple reaches the board. */
  private surroundings(radius: number) {
    const material = this.own(painted(this.kit.tone.places, this.lamps));
    const colours = {
      stone: 0x6a7f80,
      trim: 0xa88a4c,
      moss: 0x5e9040,
      wood: 0x57422e,
      plate: 0x4a4a44,
      glow: 0xffb84a,
    };
    const put = (
      name: string,
      x: number,
      y: number,
      z: number,
      turn = 0,
      size = 1,
    ) => {
      const mesh = new Mesh(
        this.own(mist(paint(this.kit, [name], [colours]))),
        material,
      );
      mesh.position.set(x, y, z);
      mesh.rotation.y = turn;
      mesh.scale.setScalar(size);
      mesh.castShadow = true;
      this.root.add(mesh);
    };
    const far = radius * row;
    const half = radius / 2;
    put("arch", 0, -0.3, -far - 0.86, 0, 0.78);
    // What stands behind the terrace shows no foot: it would hang in the air.
    put("tree", -half + 0.62, -0.25, -far - 0.82, 0.4, 0.95);
    put("rocks", half - 0.95, -0.02, -far - 0.72, 0.7, 1.1);
    put("tree", half - 0.42, -0.3, -far - 0.86, 2.4, 0.86);
    for (const side of [-1, 1]) {
      put("lamp", side * (half + 0.6), 0, far + 0.5, side * 0.3);
      put("lamp", side * (half + 0.36), 0.02, -far - 0.72, side * 0.2, 0.9);
    }
  }
  light(pos: Hex, look: Look) {
    if ((this.looks.get(key(pos)) ?? "plain") === look) return;
    this.looks.set(key(pos), look);
    const [face, i] = this.index.get(key(pos))!;
    this.tops[face].setColorAt(i, tints[look]);
    this.tops[face].instanceColor!.needsUpdate = true;
  }
  aim(targets: Hex[]) {
    const at = new Matrix4();
    targets.forEach((pos, i) =>
      this.marks.setMatrixAt(i, at.makeTranslation(spot(pos, 0.02))),
    );
    this.marks.count = targets.length;
    this.marks.instanceMatrix.needsUpdate = true;
  }
  /** `taken` is the seat of whoever stands there. */
  build(
    list: { pos: Hex; card: Card; used: boolean; taken?: number }[],
    time: number,
    fresh: boolean,
  ) {
    const now = new Set(list.map((b) => key(b.pos)));
    for (const [at, b] of this.buildings)
      if (!now.has(at)) {
        this.remove(b.group);
        this.buildings.delete(at);
      }
    for (const { pos, card, used, taken } of list) {
      let b = this.buildings.get(key(pos));
      if (!b) {
        b = this.raise(card, pos);
        b.since = fresh ? time : -9;
        b.room = taken === undefined ? 1 : 0;
        this.buildings.set(key(pos), b);
      }
      b.used = used;
      b.taken = taken;
    }
  }
  private raise(card: Card, pos: Hex): Standing {
    const { pieces, colours } = siteOf(card);
    const group = new Group();
    const look = finish();
    const material = painted(this.kit.tone.places, look);
    const piece = (names: string[], palette: Palette) => {
      const mesh = new Mesh(paint(this.kit, names, [palette]), material);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    };
    const body = piece(pieces, { stone: 0x7d8f92, ...colours });
    group.add(body);
    group.position.copy(spot(pos));
    const made: Standing = {
      group,
      finish: look,
      since: 0,
      used: false,
      room: 1,
    };
    const effect = card.kind.type === "building" ? card.kind.effect : undefined;
    if (effect?.type === "turnStartMana") {
      deepen(body.geometry);
      made.heart = piece(["well.heart"], { stone: 0x8fa3a6, ...colours });
      group.add(made.heart);
      made.gems = Array.from({ length: effect.amount }, () => {
        const gem = piece(["mana"], colours);
        gem.castShadow = false;
        group.add(gem);
        return gem;
      });
      made.sign = new Sprite(
        new SpriteMaterial({
          map: lettering("+" + effect.amount, "#8ff6ff"),
          depthWrite: false,
        }),
      );
      made.sign.scale.set(0.56, 0.28, 1);
      made.sign.renderOrder = 3;
      group.add(made.sign);
    }
    this.root.add(group);
    return made;
  }
  /** Summons that need turns: a circle of stones with an hourglass. */
  muster(list: { pos: Hex; owner: number; taken: boolean }[]) {
    const now = new Set(list.map((s) => key(s.pos)));
    for (const [at, s] of this.sites)
      if (!now.has(at)) {
        this.remove(s.group);
        this.sites.delete(at);
      }
    for (const { pos, owner, taken } of list) {
      let s = this.sites.get(key(pos));
      if (!s) {
        const colours = { glow: sides[owner].light, stone: 0x74878a };
        const ring = finish();
        const group = new Group();
        const material = painted(this.kit.tone.places, ring);
        const stones = new Mesh(
          paint(this.kit, ["scaffold"], [colours]),
          material,
        );
        const glass = new Mesh(
          paint(this.kit, ["hourglass"], [colours]),
          material,
        );
        stones.castShadow = glass.castShadow = true;
        group.add(stones, glass);
        group.position.copy(spot(pos));
        this.root.add(group);
        s = { group, glass, ring, taken };
        this.sites.set(key(pos), s);
      }
      s.taken = taken;
    }
  }
  drop(list: Hex[]) {
    const now = new Set(list.map(key));
    for (const [at, mesh] of this.drops)
      if (!now.has(at)) {
        this.remove(mesh);
        this.drops.delete(at);
      }
    for (const pos of list)
      if (!this.drops.has(key(pos))) {
        const mesh = new Mesh(
          paint(this.kit, ["chest"], [{ glow: 0xffe08a }]),
          painted(this.kit.tone.places, finish()),
        );
        mesh.castShadow = true;
        mesh.position.copy(spot(pos)).add(new Vector3(0.27, 0, 0.18));
        mesh.rotation.y = -0.5;
        this.root.add(mesh);
        this.drops.set(key(pos), mesh);
      }
  }
  private remove(o: Group | Mesh) {
    o.removeFromParent();
    o.traverse((c) => {
      if (c instanceof Mesh) {
        c.geometry.dispose();
        c.material.dispose();
      }
      if (c instanceof Sprite) {
        c.material.map?.dispose();
        c.material.dispose();
      }
    });
  }
  update(dt: number, time: number) {
    this.marks.material.uniforms.opacity.value =
      0.8 + 0.2 * Math.sin(time * 4.2);
    this.lamps.shine.value =
      1.15 + 0.1 * Math.sin(time * 7.3) * Math.sin(time * 3.1);
    for (const b of this.buildings.values()) {
      const t = Math.min(1, (time - b.since) / 0.7);
      const grown = 1 - (1 - t) ** 3;
      b.group.scale.set(1, Math.max(0.01, grown), 1);
      b.finish.whole.value = Math.min(1, t * 1.8);
      const shine = b.used
        ? 0.35
        : 1 + 0.16 * Math.sin(time * 2.3 + b.group.position.x);
      b.finish.shine.value +=
        (shine - b.finish.shine.value) * (1 - Math.exp(-6 * dt));
      const room = b.taken === undefined ? 1 : 0;
      b.room += (room - b.room) * (1 - Math.exp(-9 * dt));
      if (!b.gems) continue;
      b.heart!.visible = b.room > 0.04;
      b.heart!.scale.setScalar(Math.max(0.05, b.room));
      b.gems.forEach((gem, k) => {
        // Over an open well they float; whoever holds it has them round them.
        const angle = time * 0.9 + (k * Math.PI * 2) / b.gems!.length;
        const wide = b.gems!.length > 1 ? 0.13 : 0;
        const r = wide * b.room + 0.44 * (1 - b.room);
        gem.position.set(
          Math.sin(angle) * r,
          0.46 * b.room + 0.62 * (1 - b.room) + 0.035 * Math.sin(time * 2 + k),
          Math.cos(angle) * r,
        );
        gem.rotation.y = time * 1.3;
        gem.scale.setScalar(1.25 - 0.25 * (1 - b.room));
      });
      b.sign!.position.set(0.31, 0.44, 0.12);
      b.sign!.material.opacity = b.room;
      b.sign!.visible = b.room > 0.05;
    }
    for (const s of this.sites.values()) {
      s.glass.visible = !s.taken;
      s.glass.position.y = 0.1 + 0.03 * Math.sin(time * 1.8);
      s.glass.rotation.y = time * 0.8;
      s.ring.shine.value = 1 + 0.25 * Math.sin(time * 3);
    }
  }
  dispose() {
    for (const b of this.buildings.values()) this.remove(b.group);
    for (const s of this.sites.values()) this.remove(s.group);
    for (const d of this.drops.values()) this.remove(d);
    for (const thing of this.owned) thing.dispose();
  }
}

/** A hex's top takes the picture of the ground, its sides the paint. */
function split(block: BufferGeometry) {
  const { position } = block.attributes;
  const top: number[] = [];
  const rest: number[] = [];
  const index = block.index!.array;
  for (let i = 0; i < index.length; i += 3) {
    const corners = [index[i], index[i + 1], index[i + 2]];
    const level = corners.every((c) => position.getY(c) > -0.0015);
    (level ? top : rest).push(...corners);
  }
  const sidesOnly = block.clone().setIndex(rest);
  return { sidesOnly, top: block.setIndex(top) };
}
const span = 1.16;
function cover(top: BufferGeometry, face: number) {
  const g = top.clone();
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++)
    uv.setXY(
      i,
      ((face % 2) + 0.5 + position.getX(i) / span) / 2,
      (Math.floor(face / 2) + 0.5 + position.getZ(i) / span) / 2,
    );
  g.deleteAttribute("tint");
  return g;
}
/** A well's light comes from its middle and darkens towards the coping. */
function deepen(g: BufferGeometry) {
  const { position, tint } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    if (tint.getW(i) < 0.5 || position.getY(i) > 0.05) continue;
    const far = Math.hypot(position.getX(i), position.getZ(i)) / 0.39;
    const k = 1.7 - 1.5 * far;
    tint.setXYZW(
      i,
      tint.getX(i) * k + 0.3 * (1 - far) ** 2,
      tint.getY(i) * k,
      tint.getZ(i) * k,
      1,
    );
  }
}
/** The rock under the terrace goes down into the gorge's haze. */
function mist(g: BufferGeometry) {
  const { position, tint } = g.attributes;
  const haze = new Color(0x123f49);
  for (let i = 0; i < position.count; i++) {
    const k = Math.min(1, Math.max(0, (-0.18 - position.getY(i)) / 0.85));
    tint.setXYZW(
      i,
      tint.getX(i) + (haze.r - tint.getX(i)) * k,
      tint.getY(i) + (haze.g - tint.getY(i)) * k,
      tint.getZ(i) + (haze.b - tint.getZ(i)) * k,
      tint.getW(i),
    );
  }
  return g;
}
