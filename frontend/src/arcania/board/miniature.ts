// One figure on the board: its base and ring, its body, and how it moves.
import {
  AnimationMixer,
  Euler,
  Group,
  LoopOnce,
  LoopRepeat,
  Mesh,
  Quaternion,
  RingGeometry,
  SkinnedMesh,
  Vector3,
  type AnimationAction,
  type Object3D,
  type ShaderMaterial,
} from "three";
import type { Look, Stance } from "./cast";
import { paint, skeleton, type Kit } from "./kit";
import { finish, painted, ringed, type Finish } from "./paint";
import type { Palette, Side } from "./palette";

export type Act =
  "strike" | "cast.push" | "cast.raise" | "hurt" | "death" | "cheer";
export type State = {
  /** 0 to 1. */
  life: number;
  shield: number;
  rooted: boolean;
  /** Can still move, strike or use something. */
  ready: boolean;
  /** Its side is on turn, but it has nothing left to do. */
  spent: boolean;
  chosen: boolean;
};
type Facts = { metresPerSecond?: number; at?: number };

const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const stances: Record<Stance, { idle: string; run: string; strike: string }> = {
  arms: { idle: "arms", run: "arms", strike: "arms" },
  spear: { idle: "spear", run: "spear", strike: "spear" },
  easy: { idle: "easy", run: "easy", strike: "fists" },
  staff: { idle: "staff", run: "staff", strike: "staff" },
  two: { idle: "two", run: "two", strike: "two" },
  bow: { idle: "bow", run: "bow", strike: "bow" },
  fists: { idle: "fists", run: "fists", strike: "fists" },
  heavy: { idle: "fists", run: "heavy", strike: "heavy" },
  ride: { idle: "ride", run: "ride", strike: "ride" },
};
/** What this file turns after the movements: cloth, wings, the head. */
const loose = [
  "cape_1",
  "cape_2",
  "cape_3",
  "wing_l",
  "wing_r",
  "head",
] as const;

/** A skinned body with its movements. */
class Body {
  readonly root = new Group();
  readonly mesh: SkinnedMesh;
  readonly bone: (name: string) => Object3D | undefined;
  private mixer: AnimationMixer;
  private idle: AnimationAction;
  private go: AnimationAction;
  private shot?: { action: AnimationAction; time: number; hold: boolean };
  private swing: {
    bone: Object3D;
    rest: Quaternion;
    /** Its turn in the figure's frame while it rests. */
    stood: Quaternion;
    name: string;
  }[] = [];
  /** Takes the resting chest's frame back to the figure's. */
  private back = new Quaternion();
  private clip: (act: Act) => string;
  private pace: number;
  constructor(
    private kit: Kit,
    look: Look,
    team: Palette,
    skin: Finish,
    seed: number,
  ) {
    const colours = { ...look.colours, ...team };
    const names: string[] = [];
    const own: Palette[] = [];
    for (const part of look.parts ?? [look.creature!, ...(look.with ?? [])]) {
      names.push(typeof part === "string" ? part : part[0]);
      own.push(typeof part === "string" ? colours : { ...colours, ...part[1] });
    }
    const rig = skeleton(kit, look.creature ?? "people");
    this.mesh = new SkinnedMesh(
      paint(kit, names, own),
      painted(look.creature ? kit.tone.creatures : kit.tone.people, skin),
    );
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.bind(rig.skeleton);
    this.bone = rig.bone;
    this.root.add(rig.root, this.mesh);
    // Seen from above everything looks short, so it is drawn a little taller.
    this.root.scale.setScalar(
      look.size * (1.28 - Math.max(0, look.size - 0.6) * 0.6),
    );
    this.root.scale.y *= 1.1;
    this.mixer = new AnimationMixer(rig.root);
    const stance = stances[look.stance];
    const people = !look.creature;
    this.clip = (act) => {
      if (!people) return look.creature + "." + (/^c/.test(act) ? "cast" : act);
      switch (act) {
        case "strike":
          return "strike." + (look.strike ?? stance.strike);
        case "hurt":
          return seed % 2 ? "hurt.a" : "hurt.b";
        case "cheer":
          return look.stance === "ride" ? "strike.ride" : "cheer";
        case "death":
          return seed % 2 ? "death.back" : "death.ahead";
        default:
          return act;
      }
    };
    this.idle = this.loop(
      people ? "idle." + stance.idle : look.creature + ".idle",
    );
    this.go = this.loop(people ? "run." + stance.run : look.creature + ".move");
    // No two breathe in step.
    this.idle.time = ((seed * 0.37) % 1) * this.idle.getClip().duration;
    this.idle.timeScale =
      (look.stance === "heavy" ? 0.55 : 1) * (0.92 + ((seed * 7) % 5) * 0.04);
    this.pace = this.facts(this.go).metresPerSecond || 0;
    if (people) {
      const world = (o: Object3D) => o.getWorldQuaternion(new Quaternion());
      rig.root.updateWorldMatrix(true, true);
      const frame = world(this.root).invert();
      for (const name of loose) {
        const bone = rig.bone(name === "head" ? "Head" : name)!;
        this.swing.push({
          bone,
          rest: bone.quaternion.clone(),
          stood: world(bone).premultiply(frame),
          name,
        });
      }
      this.back = world(rig.bone("spine_03")!).premultiply(frame).invert();
    }
  }
  private action(name: string) {
    const clip = this.kit.clips.get(name);
    if (!clip) throw new Error("The board kit has no movement " + name);
    return this.mixer.clipAction(clip);
  }
  private loop(name: string) {
    const action = this.action(name).setLoop(LoopRepeat, Infinity);
    return action.play();
  }
  private facts(action: AnimationAction) {
    return action.getClip().userData as Facts;
  }
  when(act: Act) {
    return this.facts(this.action(this.clip(act))).at ?? 0;
  }
  /** Plays a movement once and says when it hits. */
  play(act: Act, speed = 1) {
    this.shot?.action.stop();
    const action = this.action(this.clip(act)).reset().setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = speed;
    action.play();
    this.shot = { action, time: 0, hold: act === "death" };
    return {
      at: (this.facts(action).at ?? 0) / speed,
      seconds: action.getClip().duration / speed,
    };
  }
  /** How high the hips are over the feet's ground. */
  hips() {
    this.root.updateWorldMatrix(false, true);
    const { y } = this.bone("pelvis")!.getWorldPosition(new Vector3());
    return y;
  }
  /** `speed` is in the model's metres a second. */
  update(dt: number, time: number, speed: number, moving: number) {
    let once = 0;
    if (this.shot) {
      const { action, hold } = this.shot;
      this.shot.time += dt;
      const seconds = action.getClip().duration / action.timeScale;
      const { time } = this.shot;
      once = ease(time / 0.09) * (hold ? 1 : ease((seconds - time) / 0.16));
      if (time >= seconds && !hold) {
        action.stop();
        this.shot = undefined;
      } else action.setEffectiveWeight(once);
    }
    this.go.timeScale = this.pace
      ? Math.min(3, speed / this.pace)
      : 1 + moving * 0.3;
    this.go.setEffectiveWeight(moving * (1 - once));
    this.idle.setEffectiveWeight((1 - moving) * (1 - once));
    // The mixer only writes what changes, so it must find its own last pose.
    const head = this.swing.at(-1);
    head?.bone.quaternion.copy(head.rest);
    this.mixer.update(dt);
    head?.rest.copy(head.bone.quaternion);
    const wind = Math.min(1, speed / 3);
    this.root.getWorldQuaternion(own).invert();
    for (const { bone, rest, stood, name } of this.swing) {
      const wing = name.startsWith("wing");
      const k = wing ? 0 : +name.slice(-1);
      const beat = wing
        ? 0.24 * Math.sin(time * 5.2) + 0.1
        : 0.05 * Math.sin(time * 2.1 - k * 0.9) + wind * 0.3;
      if (name === "head") {
        // The camera looks down on everybody: they look up a little.
        turn.setFromAxisAngle(across, -0.3);
      } else
        turn.setFromEuler(
          euler.set(
            wing ? 0 : beat,
            wing
              ? name === "wing_l"
                ? beat
                : -beat
              : 0.03 * Math.sin(time + k),
            0,
          ),
        );
      // All turns are about the figure's own axes, whatever way a bone lies.
      bone.parent!.getWorldQuaternion(above).premultiply(own);
      if (name === "cape_1" && !this.shot?.hold) {
        // A cape hangs from the shoulders and turns with them. It does not
        // bow with the chest.
        ahead
          .set(0, 0, 1)
          .applyQuaternion(turned.copy(above).multiply(this.back));
        heading.setFromAxisAngle(up, Math.atan2(ahead.x, ahead.z));
        bone.quaternion
          .copy(above.invert())
          .multiply(heading)
          .multiply(turn)
          .multiply(stood);
        continue;
      }
      bone.quaternion
        .copy(above)
        .invert()
        .multiply(turn)
        .multiply(above)
        .multiply(rest);
    }
  }
  dispose() {
    this.mixer.stopAllAction();
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
    (this.mesh.material as { dispose(): void }).dispose();
  }
}
const euler = new Euler();
const turn = new Quaternion();
const above = new Quaternion();
const own = new Quaternion();
const heading = new Quaternion();
const turned = new Quaternion();
const ahead = new Vector3();
const across = new Vector3(1, 0, 0);
const up = new Vector3(0, 1, 0);

const ringShape = new RingGeometry(0.34, 0.5, 48);
/** A plinth is this high while its figure stands still. */
const plinth = 0.052;

type Way = {
  from: Vector3;
  to: Vector3;
  time: number;
  seconds: number;
  how: "walk" | "slide" | "blink";
};
export class Miniature {
  readonly root = new Group();
  readonly look: Look;
  private bodies: Body[];
  private body = new Group();
  private base: Mesh;
  private ring: Mesh<RingGeometry, ShaderMaterial>;
  private roots: Mesh;
  private wards = new Group();
  private skin: Finish;
  private stone = finish();
  private way?: Way;
  private yaw: number;
  private aim: number;
  private rest: number;
  /** Seconds until it turns back to face the camera. */
  private hold = 0;
  private moving = 0;
  private stand = 1;
  private arrival = 1;
  private leaving = -1;
  private bound = 0;
  private guard = 0;
  private state: State = {
    life: 1,
    shield: 0,
    rooted: false,
    ready: false,
    spent: false,
    chosen: false,
  };
  gone = false;
  constructor(kit: Kit, look: Look, side: Side, team: number, seed: number) {
    this.look = look;
    this.skin = finish(side.light);
    this.skin.rim.value.multiplyScalar(0.38);
    const cloth = { team: side.cloth };
    const first = new Body(kit, look, cloth, this.skin, seed);
    this.bodies = [first];
    this.body.add(first.root);
    if (look.rider) {
      const rider = new Body(kit, look.rider, cloth, this.skin, seed + 1);
      const saddle = first.bone("saddle")!;
      rider.root.scale.setScalar(look.rider.size / look.size);
      // The hips sit on the saddle.
      rider.update(0, 0, 0, 0);
      rider.root.position.y = -rider.hips();
      saddle.add(rider.root);
      this.bodies.push(rider);
    }
    const mesh = (names: string[], colours: Palette) => {
      const made = new Mesh(
        paint(kit, names, [colours]),
        painted(kit.tone.places, this.stone),
      );
      made.castShadow = made.receiveShadow = true;
      return made;
    };
    this.base = mesh(["base"], { ...cloth, stone: 0x46525a });
    this.roots = mesh(["roots"], { wood: 0x5f4a30, moss: 0x7ca84a });
    this.roots.visible = false;
    for (let k = 0; k < 4; k++) {
      const ward = mesh(["ward"], { glow: 0x9fe4ff, trim: 0xffd97a });
      const angle = (k * Math.PI) / 2;
      ward.position.set(Math.sin(angle) * 0.4, 0.34, Math.cos(angle) * 0.4);
      ward.rotation.y = angle;
      ward.scale.setScalar(1.45);
      ward.castShadow = false;
      this.wards.add(ward);
    }
    this.wards.visible = false;
    this.ring = new Mesh(ringShape, ringed(side.light, side.mate));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.012;
    this.ring.renderOrder = 1;
    this.root.add(this.base, this.ring, this.body, this.roots, this.wards);
    // At rest the sides look past each other, half towards the camera.
    this.rest = this.yaw = this.aim = team === 0 ? 0.62 : -0.62;
  }
  set(state: State) {
    this.state = state;
    const { uniforms } = this.ring.material;
    uniforms.life.value = state.life;
    uniforms.ready.value = state.ready ? 1 : 0;
    uniforms.chosen.value = state.chosen ? 1 : 0;
  }
  place(at: Vector3) {
    this.way = undefined;
    this.root.position.copy(at);
  }
  face(at: Vector3, seconds = 0.9) {
    const { x, z } = this.root.position;
    if (Math.hypot(at.x - x, at.z - z) < 0.05) return;
    this.aim = Math.atan2(at.x - x, at.z - z);
    this.hold = seconds;
  }
  /** Goes to another hex and says how long it takes. */
  travel(to: Vector3, how: Way["how"], speed = 1) {
    const from = this.root.position.clone();
    const far = from.distanceTo(to);
    const seconds =
      (how === "blink" ? 0.5 : how === "slide" ? 0.34 : 0.2 + 0.36 * far) /
      speed;
    this.way = { from, to: to.clone(), time: 0, seconds, how };
    if (how === "walk") this.face(to, seconds + 0.5);
    return seconds;
  }
  act(act: Act, speed = 1) {
    if (this.leaving >= 0) return { at: 0, seconds: 0 };
    if (act === "death") this.leaving = 0;
    const played = this.bodies.map((body) => body.play(act, speed));
    return played.at(-1)!;
  }
  /** How long a movement takes to its blow. */
  when(act: Act) {
    return this.bodies.at(-1)!.when(act);
  }
  /** A blow lands: it lights up for a moment. */
  struck() {
    this.skin.flash.value = 0.5;
  }
  arrive() {
    this.arrival = 0;
  }
  /** Where a spell meets it. */
  heart(out: Vector3) {
    return out
      .copy(this.root.position)
      .setY(this.root.position.y + 0.42 + (this.look.float ?? 0));
  }
  update(dt: number, time: number) {
    let speed = 0;
    let walking = 0;
    this.skin.whole.value = 1;
    if (this.way) {
      const { from, to, seconds, how } = this.way;
      const before = this.root.position.clone();
      this.way.time += dt;
      const t = Math.min(1, this.way.time / seconds);
      if (how === "blink") {
        this.root.position.copy(t < 0.5 ? from : to);
        this.skin.whole.value = Math.abs(1 - 2 * t);
      } else {
        const k = how === "walk" ? t + (ease(t) - t) * 0.7 : 1 - (1 - t) ** 3;
        this.root.position.lerpVectors(from, to, k);
        if (how === "walk") {
          walking = 1;
          if (dt)
            speed = this.root.position.distanceTo(before) / dt / this.look.size;
        }
      }
      if (t >= 1) this.way = undefined;
    }
    const near = (from: number, to: number, rate: number) =>
      from + (to - from) * (1 - Math.exp(-rate * dt));
    this.moving = near(this.moving, walking, 16);
    if (Math.abs(this.moving - walking) < 0.01) this.moving = walking;
    // It steps down from its plinth to walk.
    this.stand = near(this.stand, walking ? 0.08 : 1, 14);
    this.hold -= dt;
    if (this.hold < 0) this.aim = this.rest;
    const off = Math.atan2(
      Math.sin(this.aim - this.yaw),
      Math.cos(this.aim - this.yaw),
    );
    this.yaw += off * (1 - Math.exp(-(this.hold < 0 ? 5 : 15) * dt));
    this.body.rotation.y = this.yaw;
    if (this.arrival < 1) this.arrival = Math.min(1, this.arrival + dt / 0.5);
    const drop = this.arrival < 1 ? 0.5 * (1 - ease(this.arrival / 0.7)) : 0;
    if (this.arrival < 1)
      this.skin.whole.value = Math.min(1, this.arrival * 1.6);
    if (this.look.ghost) this.skin.shine.value = 1 + 0.2 * Math.sin(time * 3);
    this.body.position.y =
      plinth * this.stand +
      drop +
      (this.look.float
        ? this.look.float * (1 + 0.16 * Math.sin(time * 2.2))
        : 0);
    this.base.scale.y = this.stand;
    if (this.leaving >= 0) {
      this.leaving += dt;
      const out = ease((this.leaving - 0.95) / 0.55);
      this.skin.whole.value = this.stone.whole.value = 1 - out;
      this.ring.material.uniforms.opacity.value = 1 - ease(this.leaving / 0.4);
      this.gone = this.leaving > 1.55;
    }
    this.skin.flash.value = Math.max(0, this.skin.flash.value - dt * 3.6);
    this.skin.spent.value = near(
      this.skin.spent.value,
      this.state.spent ? 1 : 0,
      6,
    );
    this.ring.material.uniforms.time.value = time;
    this.bound = near(this.bound, this.state.rooted ? 1 : 0, 7);
    this.roots.visible = this.bound > 0.02;
    this.roots.scale.set(1, this.bound, 1);
    this.guard = near(this.guard, this.state.shield > 0 ? 1 : 0, 7);
    this.wards.visible = this.guard > 0.02;
    this.wards.scale.setScalar(this.guard * 1.12);
    this.wards.rotation.y = time * 0.7;
    this.wards.children.forEach((ward, k) => {
      ward.visible = k < Math.max(2, Math.min(4, this.state.shield));
      ward.position.y = 0.34 + 0.03 * Math.sin(time * 2 + k * 1.6);
    });
    for (const body of this.bodies) body.update(dt, time, speed, this.moving);
  }
  dispose() {
    for (const body of this.bodies) body.dispose();
    this.root.traverse((o) => {
      if (o instanceof Mesh && !(o instanceof SkinnedMesh)) {
        if (o.geometry !== ringShape) o.geometry.dispose();
        o.material.dispose();
      }
    });
    this.root.removeFromParent();
  }
}
