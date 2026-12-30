// Light, smoke and flying things. Everything is drawn from shapes made here,
// so effects add nothing to the download.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RingGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Object3D,
} from "three";
import type { Element, Look } from "./cast";
import { paint, type Kit } from "./kit";
import { finish, light, painted } from "./paint";

const sprites = [
  "dot",
  "star",
  "ring",
  "puff",
  "flame",
  "shard",
  "leaf",
  "plus",
  "rune",
  "flake",
  "drop",
  "streak",
] as const;
type Shape = (typeof sprites)[number];
const cell = 64;
function sheet() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = cell * 4;
  const c = canvas.getContext("2d")!;
  const draw: Record<Shape, () => void> = {
    dot() {
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 30);
      g.addColorStop(0, "#fff");
      g.addColorStop(0.3, "#fffb");
      g.addColorStop(1, "#fff0");
      c.fillStyle = g;
      c.fillRect(-32, -32, 64, 64);
    },
    star() {
      for (const [a, b] of [
        [30, 4],
        [4, 30],
        [14, 14],
      ]) {
        const g = c.createRadialGradient(0, 0, 0, 0, 0, Math.max(a, b));
        g.addColorStop(0, "#fff");
        g.addColorStop(1, "#fff0");
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(0, 0, a, b, 0, 0, 7);
        c.fill();
      }
    },
    ring() {
      c.lineWidth = 5;
      c.beginPath();
      c.arc(0, 0, 24, 0, 7);
      c.stroke();
    },
    puff() {
      for (const [x, y, r] of [
        [0, 4, 19],
        [-11, -2, 14],
        [11, -4, 15],
        [2, -11, 13],
      ]) {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "#fff9");
        g.addColorStop(1, "#fff0");
        c.fillStyle = g;
        c.fillRect(-32, -32, 64, 64);
      }
    },
    flame() {
      const g = c.createRadialGradient(0, 10, 0, 0, 6, 30);
      g.addColorStop(0, "#fff");
      g.addColorStop(0.5, "#fffc");
      g.addColorStop(1, "#fff0");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, -30);
      c.bezierCurveTo(6, -10, 20, 0, 16, 15);
      c.bezierCurveTo(12, 30, -12, 30, -16, 15);
      c.bezierCurveTo(-20, 0, -6, -10, 0, -30);
      c.fill();
    },
    shard() {
      c.beginPath();
      c.moveTo(0, -28);
      c.lineTo(9, 2);
      c.lineTo(0, 24);
      c.lineTo(-9, -4);
      c.fill();
    },
    leaf() {
      c.beginPath();
      c.moveTo(0, -26);
      c.quadraticCurveTo(20, -4, 0, 24);
      c.quadraticCurveTo(-20, -4, 0, -26);
      c.fill();
    },
    plus() {
      c.fillRect(-7, -22, 14, 44);
      c.fillRect(-22, -7, 44, 14);
    },
    rune() {
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(-10, 24);
      c.lineTo(-10, -24);
      c.lineTo(12, -8);
      c.lineTo(-10, 4);
      c.lineTo(14, 24);
      c.stroke();
    },
    flake() {
      c.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        c.rotate(Math.PI / 3);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -27);
        c.moveTo(-8, -22);
        c.lineTo(0, -14);
        c.lineTo(8, -22);
        c.stroke();
      }
    },
    drop() {
      c.beginPath();
      c.moveTo(0, -26);
      c.bezierCurveTo(4, -8, 14, 0, 13, 11);
      c.bezierCurveTo(11, 24, -11, 24, -13, 11);
      c.bezierCurveTo(-14, 0, -4, -8, 0, -26);
      c.fill();
    },
    streak() {
      const g = c.createLinearGradient(0, -30, 0, 30);
      g.addColorStop(0, "#fff0");
      g.addColorStop(0.5, "#fff");
      g.addColorStop(1, "#fff0");
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(0, 0, 3.5, 30, 0, 0, 7);
      c.fill();
    },
  };
  sprites.forEach((name, i) => {
    c.save();
    c.translate(((i % 4) + 0.5) * cell, (Math.floor(i / 4) + 0.5) * cell);
    c.fillStyle = c.strokeStyle = "#fff";
    c.lineCap = c.lineJoin = "round";
    draw[name]();
    c.restore();
  });
  const map = new CanvasTexture(canvas);
  map.flipY = false;
  return map;
}

const most = 700;
type Grain = {
  at: Vector3;
  go: Vector3;
  age: number;
  life: number;
  size: number;
  grow: number;
  spin: number;
  turn: number;
  weight: number;
  drag: number;
  colour: Color;
  /** 0 adds light, 1 covers what is behind. */
  body: number;
  shape: number;
  /** Where it is drawn to. */
  pull?: Vector3;
  /** Part of the air, not of something that happens. */
  calm: boolean;
};
type Burst = {
  shape: Shape;
  colour: number;
  count: number;
  life?: number;
  size?: number;
  grow?: number;
  /** How fast it flies apart, and how much of that goes up. */
  speed?: number;
  up?: number;
  spread?: number;
  weight?: number;
  drag?: number;
  spin?: number;
  body?: number;
  pull?: Vector3;
  calm?: boolean;
};
/** What each element looks like when it arrives. */
const matter: Record<
  Element,
  { colour: number; second: number; bursts: Burst[] }
> = {
  fire: {
    colour: 0xff8a2c,
    second: 0xffd67a,
    bursts: [
      {
        shape: "flame",
        colour: 0xff7a22,
        count: 16,
        size: 0.24,
        speed: 0.7,
        up: 1.1,
        weight: -0.9,
        life: 0.6,
      },
      {
        shape: "dot",
        colour: 0xffc65a,
        count: 8,
        size: 0.34,
        speed: 0.3,
        life: 0.28,
      },
      {
        shape: "star",
        colour: 0xffd070,
        count: 12,
        size: 0.1,
        speed: 1.8,
        up: 1.4,
        weight: 3,
        life: 0.7,
      },
      {
        shape: "puff",
        colour: 0x3a2c30,
        count: 6,
        size: 0.3,
        grow: 0.5,
        speed: 0.3,
        up: 0.6,
        body: 0.7,
        life: 0.9,
      },
    ],
  },
  frost: {
    colour: 0x9fe8ff,
    second: 0xffffff,
    bursts: [
      {
        shape: "shard",
        colour: 0xbdf0ff,
        count: 14,
        size: 0.17,
        speed: 1.6,
        up: 1.2,
        weight: 4,
        spin: 6,
        body: 0.5,
        life: 0.6,
      },
      {
        shape: "flake",
        colour: 0xe8fbff,
        count: 9,
        size: 0.14,
        speed: 0.6,
        up: 0.7,
        weight: 0.6,
        spin: 2,
        life: 0.9,
      },
      {
        shape: "dot",
        colour: 0x7fd4ff,
        count: 6,
        size: 0.36,
        speed: 0.2,
        life: 0.3,
      },
    ],
  },
  storm: {
    colour: 0xbfe2ff,
    second: 0x7fa2ff,
    bursts: [
      {
        shape: "star",
        colour: 0xd8ecff,
        count: 16,
        size: 0.18,
        speed: 2.4,
        up: 0.9,
        drag: 4,
        life: 0.4,
      },
      {
        shape: "dot",
        colour: 0x8fb4ff,
        count: 5,
        size: 0.5,
        speed: 0.1,
        life: 0.2,
      },
      {
        shape: "streak",
        colour: 0xeaf4ff,
        count: 8,
        size: 0.26,
        speed: 1.4,
        up: 1,
        spin: 5,
        life: 0.35,
      },
    ],
  },
  arcane: {
    colour: 0xb98cff,
    second: 0x7ff3ff,
    bursts: [
      {
        shape: "rune",
        colour: 0xc9a2ff,
        count: 8,
        size: 0.17,
        speed: 0.8,
        up: 0.8,
        spin: 1.5,
        life: 0.8,
      },
      {
        shape: "star",
        colour: 0x8ff0ff,
        count: 14,
        size: 0.13,
        speed: 1.5,
        up: 0.7,
        drag: 3,
        life: 0.6,
      },
      {
        shape: "dot",
        colour: 0xa06cff,
        count: 5,
        size: 0.42,
        speed: 0.2,
        life: 0.3,
      },
    ],
  },
  light: {
    colour: 0xffe59a,
    second: 0xffffff,
    bursts: [
      {
        shape: "star",
        colour: 0xfff0b8,
        count: 14,
        size: 0.17,
        speed: 1.1,
        up: 1,
        drag: 2,
        life: 0.7,
      },
      {
        shape: "streak",
        colour: 0xffe08a,
        count: 10,
        size: 0.32,
        speed: 0.4,
        up: 1.2,
        life: 0.5,
      },
      {
        shape: "dot",
        colour: 0xffd870,
        count: 5,
        size: 0.4,
        speed: 0.1,
        life: 0.32,
      },
    ],
  },
  nature: {
    colour: 0xa8e060,
    second: 0xffc0dc,
    bursts: [
      {
        shape: "leaf",
        colour: 0x86c84e,
        count: 14,
        size: 0.14,
        speed: 1.1,
        up: 1.2,
        weight: 1.4,
        spin: 4,
        body: 0.8,
        life: 0.9,
      },
      {
        shape: "dot",
        colour: 0xb8f07a,
        count: 7,
        size: 0.24,
        speed: 0.4,
        up: 0.6,
        life: 0.4,
      },
    ],
  },
  water: {
    colour: 0x74e4ec,
    second: 0xe0ffff,
    bursts: [
      {
        shape: "drop",
        colour: 0x8ff0f4,
        count: 16,
        size: 0.13,
        speed: 1.3,
        up: 1.8,
        weight: 5,
        body: 0.4,
        life: 0.7,
      },
      {
        shape: "ring",
        colour: 0xaef8ff,
        count: 3,
        size: 0.2,
        grow: 1.6,
        speed: 0.1,
        life: 0.5,
      },
    ],
  },
  blood: {
    colour: 0xff4a68,
    second: 0xffa0b0,
    bursts: [
      {
        shape: "drop",
        colour: 0xe0304e,
        count: 14,
        size: 0.12,
        speed: 1.2,
        up: 1.2,
        weight: 4,
        body: 0.6,
        life: 0.6,
      },
      {
        shape: "dot",
        colour: 0xff3a5c,
        count: 5,
        size: 0.36,
        speed: 0.2,
        life: 0.35,
      },
    ],
  },
  wind: {
    colour: 0xdff6f0,
    second: 0xffffff,
    bursts: [
      {
        shape: "streak",
        colour: 0xe8fffa,
        count: 14,
        size: 0.3,
        speed: 1.8,
        up: 0.4,
        drag: 3,
        spin: 3,
        life: 0.45,
      },
      {
        shape: "puff",
        colour: 0xc8d8d4,
        count: 6,
        size: 0.24,
        grow: 0.7,
        speed: 0.6,
        body: 0.25,
        life: 0.6,
      },
    ],
  },
  stone: {
    colour: 0xd8c8a4,
    second: 0xfff0d0,
    bursts: [
      {
        shape: "shard",
        colour: 0x9a8f80,
        count: 12,
        size: 0.13,
        speed: 1.6,
        up: 1.6,
        weight: 6,
        spin: 8,
        body: 1,
        life: 0.65,
      },
      {
        shape: "puff",
        colour: 0xb0a48c,
        count: 8,
        size: 0.28,
        grow: 0.6,
        speed: 0.6,
        up: 0.3,
        body: 0.6,
        life: 0.8,
      },
    ],
  },
  blade: {
    colour: 0xffffff,
    second: 0xffe6b0,
    bursts: [
      {
        shape: "star",
        colour: 0xfff4d8,
        count: 9,
        size: 0.15,
        speed: 2,
        up: 0.8,
        drag: 4,
        life: 0.35,
      },
      {
        shape: "streak",
        colour: 0xffffff,
        count: 3,
        size: 0.6,
        speed: 0.2,
        spin: 1,
        life: 0.18,
      },
    ],
  },
  arrow: {
    colour: 0xffeec0,
    second: 0xffffff,
    bursts: [
      {
        shape: "star",
        colour: 0xfff0c8,
        count: 8,
        size: 0.13,
        speed: 1.7,
        up: 0.8,
        drag: 4,
        life: 0.35,
      },
      {
        shape: "puff",
        colour: 0xc8b898,
        count: 3,
        size: 0.2,
        grow: 0.4,
        speed: 0.3,
        body: 0.4,
        life: 0.4,
      },
    ],
  },
};

type Task = {
  seconds: number;
  time: number;
  run: (t: number, dt: number) => void;
  end?: () => void;
};
const scratch = new Vector3();
const up = new Vector3(0, 1, 0);

/** A flat ring or strip whose edges fade: `strength` per corner. */
function faded(geometry: BufferGeometry, strength: (i: number) => number) {
  const { count } = geometry.attributes.position;
  geometry.setAttribute(
    "strength",
    new BufferAttribute(
      Float32Array.from({ length: count }, (_, i) => strength(i)),
      1,
    ),
  );
  return geometry;
}
const waveShape = faded(
  new RingGeometry(0.72, 1, 48, 2).rotateX(-Math.PI / 2),
  (i) => [0, 0.45, 1][Math.floor(i / 49)],
);
const columnShape = (() => {
  // Two crossed panes that fade upwards.
  const g = new BufferGeometry();
  const p: number[] = [];
  const s: number[] = [];
  for (const [x, z] of [
    [1, 0],
    [0.5, 0.87],
    [-0.5, 0.87],
  ])
    for (const [side, y, k] of [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [-1, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
      [0, 1, 0],
    ]) {
      p.push(x * side, y, z * side);
      s.push(k);
    }
  g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute("strength", new BufferAttribute(new Float32Array(s), 1));
  return g;
})();

export class Effects {
  readonly root = new Group();
  private grains: Grain[] = [];
  private tasks: Task[] = [];
  private cloud: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private numbers = new Map<string, SpriteMaterial>();
  private meshes = new Map<string, Mesh>();
  constructor(private kit: Kit) {
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      "position",
      new BufferAttribute(
        new Float32Array([
          -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
        ]),
        3,
      ),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute(
      "spot",
      new InstancedBufferAttribute(new Float32Array(most * 4), 4),
    );
    g.setAttribute(
      "shade",
      new InstancedBufferAttribute(new Float32Array(most * 4), 4),
    );
    g.setAttribute(
      "kind",
      new InstancedBufferAttribute(new Float32Array(most * 3), 3),
    );
    this.cloud = new Mesh(
      g,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        uniforms: { map: { value: sheet() } },
        vertexShader: /* glsl */ `
          attribute vec4 spot;
          attribute vec4 shade;
          attribute vec3 kind;
          varying vec2 at;
          varying vec4 vShade;
          varying float vBody;
          void main() {
            float c = cos(kind.y), s = sin(kind.y);
            vec2 p = mat2(c, s, -s, c) * position.xy * spot.w;
            vec4 view = modelViewMatrix * vec4(spot.xyz, 1.0);
            view.xy += p;
            gl_Position = projectionMatrix * view;
            at = (vec2(mod(kind.x, 4.0), floor(kind.x / 4.0)) + vec2(position.x + 0.5, 0.5 - position.y)) / 4.0;
            vShade = shade;
            vBody = kind.z;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D map;
          varying vec2 at;
          varying vec4 vShade;
          varying float vBody;
          void main() {
            float a = texture2D(map, at).a * vShade.a;
            gl_FragColor = vec4(vShade.rgb, 1.0);
            #include <colorspace_fragment>
            gl_FragColor = vec4(gl_FragColor.rgb * a, a * vBody);
          }`,
      }),
    );
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = 5;
    this.root.add(this.cloud);
  }
  get busy() {
    return this.tasks.length > 0 || this.grains.some((p) => !p.calm);
  }
  private task(seconds: number, run: Task["run"], end?: () => void) {
    this.tasks.push({ seconds, time: 0, run, end });
  }
  burst(at: Vector3, b: Burst, scale = 1) {
    const { speed = 1, up = 0.5, spread = 0.12, size = 0.2, life = 0.5 } = b;
    for (let i = 0; i < b.count && this.grains.length < most; i++) {
      const angle = Math.random() * Math.PI * 2;
      const push = speed * (0.35 + 0.65 * Math.random()) * scale;
      const wide = spread * Math.sqrt(Math.random()) * scale;
      this.grains.push({
        at: new Vector3(
          at.x + Math.cos(angle) * wide,
          at.y + (Math.random() - 0.4) * wide,
          at.z + Math.sin(angle) * wide,
        ),
        go: new Vector3(
          Math.cos(angle) * push,
          up * (0.4 + 0.9 * Math.random()) * scale,
          Math.sin(angle) * push,
        ),
        age: 0,
        life: life * (0.7 + 0.6 * Math.random()),
        size: size * (0.7 + 0.6 * Math.random()) * scale,
        grow: b.grow ?? 0,
        spin: (b.spin ?? 0) * (Math.random() - 0.5) * 2,
        turn: b.spin ? Math.random() * 7 : 0,
        weight: b.weight ?? 0,
        drag: b.drag ?? 1,
        colour: new Color(b.colour),
        body: b.body ?? 0,
        shape: sprites.indexOf(b.shape),
        pull: b.pull,
        calm: b.calm ?? false,
      });
    }
  }
  /** Something of this element lands here. */
  hit(element: Element, at: Vector3, scale = 1) {
    for (const b of matter[element].bursts) this.burst(at, b, scale * 1.3);
  }
  /** A ring that runs outwards over the ground. */
  wave(colour: number, at: Vector3, radius: number, seconds = 0.55) {
    const mesh = new Mesh(waveShape, light(colour));
    mesh.position.set(at.x, 0.05, at.z);
    mesh.renderOrder = 2;
    this.show(mesh, seconds, (t) => {
      mesh.scale.setScalar(0.15 + radius * (1 - (1 - t) ** 2));
      mesh.material.uniforms.opacity.value = (1 - t) * 0.95;
    });
  }
  column(colour: number, at: Vector3, seconds = 0.8, wide = 0.36) {
    const mesh = new Mesh(columnShape, light(colour));
    mesh.position.set(at.x, 0.03, at.z);
    mesh.renderOrder = 4;
    this.show(mesh, seconds, (t) => {
      mesh.scale.set(wide * (1 - t * 0.6), 1.5 + t, wide * (1 - t * 0.6));
      mesh.material.uniforms.opacity.value = Math.sin(Math.PI * Math.sqrt(t));
    });
  }
  private show(
    mesh: Mesh<BufferGeometry, ShaderMaterial>,
    seconds: number,
    run: Task["run"],
  ) {
    this.root.add(mesh);
    this.task(seconds, run, () => {
      mesh.removeFromParent();
      mesh.material.dispose();
    });
  }
  /** A ribbon of light. A crooked one jumps like lightning. */
  beam(
    colour: number,
    from: Vector3,
    to: Vector3,
    { seconds = 0.35, wide = 0.07, crooked = 0 } = {},
  ) {
    const steps = crooked ? 9 : 1;
    const g = new BufferGeometry();
    const count = (steps + 1) * 3;
    g.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(count * 3), 3),
    );
    faded(g, (i) => (i % 3 === 1 ? 1 : 0));
    const index: number[] = [];
    for (let i = 0; i < steps; i++)
      for (const [a, b, c] of [
        [0, 1, 4],
        [0, 4, 3],
        [1, 2, 5],
        [1, 5, 4],
      ])
        index.push(i * 3 + a, i * 3 + b, i * 3 + c);
    g.setIndex(index);
    const mesh = new Mesh(g, light(colour));
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    // The camera looks down at 43 degrees and never turns.
    const side = to
      .clone()
      .sub(from)
      .cross(new Vector3(0, 0.68, 0.733))
      .normalize();
    let next = 0;
    const { position } = g.attributes;
    const lay = (width: number) => {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        scratch.lerpVectors(from, to, t);
        if (crooked && i > 0 && i < steps) {
          scratch.addScaledVector(side, (Math.random() - 0.5) * crooked);
          scratch.y += (Math.random() - 0.5) * crooked;
        }
        for (const k of [-1, 0, 1])
          position.setXYZ(
            i * 3 + k + 1,
            scratch.x + side.x * width * k,
            scratch.y + side.y * width * k,
            scratch.z + side.z * width * k,
          );
      }
      position.needsUpdate = true;
    };
    this.show(mesh, seconds, (t, dt) => {
      next -= dt;
      if (!crooked || next <= 0) {
        lay(wide * (1 - t * 0.5));
        next = 0.045;
      }
      mesh.material.uniforms.opacity.value = 1 - t ** 3;
      if (t >= 1) g.dispose();
    });
  }
  /** Something flies there and lands after the seconds this returns. */
  fly(
    from: Vector3,
    to: Vector3,
    element: Element,
    what: Look["shot"] = "orb",
    speed = 7,
  ) {
    const far = from.distanceTo(to);
    const seconds = Math.max(0.12, far / speed);
    const { colour, second, bursts } = matter[element];
    const arc = what === "boulder" ? far * 0.42 : what === "orb" ? 0.14 : 0.06;
    const thing = what === "orb" ? undefined : this.thing(what);
    if (thing) this.root.add(thing);
    const at = new Vector3();
    const next = new Vector3();
    const path = (t: number, out: Vector3) => {
      out.lerpVectors(from, to, t);
      out.y += arc * 4 * t * (1 - t);
    };
    this.task(
      seconds,
      (t) => {
        path(t, at);
        path(Math.min(1, t + 0.03), next);
        if (thing) {
          thing.position.copy(at);
          if (what === "boulder") thing.rotation.set(t * 9, 0, t * 4);
          else if (t < 0.97) thing.lookAt(next);
        }
        const strong = what === "orb" || element === "fire";
        this.burst(at, {
          shape: "dot",
          colour: strong ? colour : second,
          count: strong ? 2 : 1,
          size: strong ? 0.26 : 0.1,
          speed: 0.05,
          up: 0,
          spread: 0.03,
          life: 0.22,
        });
        if (strong)
          this.burst(
            at,
            { ...bursts[0], count: 1, speed: 0.2, up: 0.2, life: 0.35 },
            0.8,
          );
      },
      () => thing?.removeFromParent(),
    );
    return seconds;
  }
  private thing(what: "arrow" | "bolt" | "boulder") {
    const name = what === "boulder" ? "boulder" : "arrow";
    let mesh = this.meshes.get(name);
    if (!mesh) {
      mesh = new Mesh(
        paint(this.kit, [name], [{ team: 0xf0e4c8 }]),
        painted(this.kit.tone.places, finish()),
      );
      this.meshes.set(name, mesh);
    }
    const copy: Object3D = mesh.clone();
    if (what === "bolt") copy.scale.setScalar(1.5);
    return copy;
  }
  /** Motes that leave one figure for another. */
  drift(from: Vector3, to: Vector3, colour: number, shape: Shape = "dot") {
    this.burst(from, {
      shape,
      colour,
      count: 14,
      size: 0.13,
      speed: 0.9,
      up: 0.9,
      life: 0.75,
      drag: 2.4,
      pull: to.clone(),
    });
  }
  number(value: number, at: Vector3, colour: string) {
    const text = (value > 0 ? "+" : "−") + Math.abs(value);
    const key = text + colour;
    let material = this.numbers.get(key);
    if (!material) {
      material = new SpriteMaterial({
        map: lettering(text, colour),
        depthTest: false,
        depthWrite: false,
      });
      this.numbers.set(key, material);
    }
    const sprite = new Sprite(material.clone());
    sprite.renderOrder = 10;
    this.root.add(sprite);
    const x = at.x + (Math.random() - 0.5) * 0.12;
    this.task(
      1.05,
      (t) => {
        const pop =
          t < 0.14
            ? 0.6 + (t / 0.14) * 0.6
            : 1.2 - Math.min(0.2, (t - 0.14) * 1.4);
        sprite.position.set(x, at.y + 0.42 + 0.34 * Math.sqrt(t), at.z);
        sprite.scale.set(0.9 * pop, 0.45 * pop, 1);
        sprite.material.opacity = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
      },
      () => {
        sprite.removeFromParent();
        sprite.material.dispose();
      },
    );
  }
  update(dt: number) {
    for (const task of [...this.tasks]) {
      task.time += dt;
      task.run(Math.min(1, task.time / task.seconds), dt);
      if (task.time >= task.seconds) {
        this.tasks.splice(this.tasks.indexOf(task), 1);
        task.end?.();
      }
    }
    const { spot, shade, kind } = this.cloud.geometry.attributes;
    let n = 0;
    this.grains = this.grains.filter((p) => {
      p.age += dt;
      if (p.age >= p.life) return false;
      const t = p.age / p.life;
      if (p.pull) {
        scratch.copy(p.pull).sub(p.at);
        p.go.addScaledVector(scratch, dt * 26 * t * t);
        p.go.multiplyScalar(Math.exp(-(p.drag + 7 * t) * dt));
      } else p.go.multiplyScalar(Math.exp(-p.drag * dt));
      p.go.addScaledVector(up, -p.weight * dt);
      p.at.addScaledVector(p.go, dt);
      if (p.at.y < 0.03) {
        p.at.y = 0.03;
        p.go.y *= -0.3;
      }
      p.turn += p.spin * dt;
      spot.setXYZW(n, p.at.x, p.at.y, p.at.z, p.size + p.grow * p.age);
      shade.setXYZW(
        n,
        p.colour.r,
        p.colour.g,
        p.colour.b,
        Math.min(1, t * 9) * (1 - t * t),
      );
      kind.setXYZ(n, p.shape, p.turn, p.body);
      n++;
      return true;
    });
    this.cloud.geometry.instanceCount = n;
    this.cloud.visible = n > 0;
    if (n)
      for (const a of [spot, shade, kind]) {
        (a as InstancedBufferAttribute).clearUpdateRanges();
        (a as InstancedBufferAttribute).addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
  }
  dispose() {
    for (const task of this.tasks) task.end?.();
    this.cloud.material.uniforms.map.value.dispose();
    this.cloud.material.dispose();
    this.cloud.geometry.dispose();
    for (const m of this.numbers.values()) {
      m.map?.dispose();
      m.dispose();
    }
    for (const m of this.meshes.values()) m.geometry.dispose();
  }
}

/** A short text on a picture of its own. */
export function lettering(text: string, colour: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const c = canvas.getContext("2d")!;
  c.font = "bold 50px Georgia, serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.lineWidth = 11;
  c.strokeStyle = "#0b1418";
  c.strokeText(text, 64, 34);
  c.fillStyle = colour;
  c.fillText(text, 64, 34);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}
export const colourOf = (element: Element) => matter[element].colour;
