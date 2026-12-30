// The models of the board: the kit `arcania-board` (kits/arcania-board.md). It
// ships pieces without colours.
// `build` puts pieces together and paints them into one mesh.
import {
  AnimationClip,
  Bone,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  Object3D,
  SRGBColorSpace,
  Skeleton,
  SkinnedMesh,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import people from "../../../../assets/kits/arcania-board/arcania-board.people.glb";
import creatures from "../../../../assets/kits/arcania-board/arcania-board.creatures.glb";
import places from "../../../../assets/kits/arcania-board/arcania-board.places.glb";
import peopleTone from "../../../../assets/kits/arcania-board/arcania-board.people-tone.webp";
import creaturesTone from "../../../../assets/kits/arcania-board/arcania-board.creatures-tone.webp";
import placesTone from "../../../../assets/kits/arcania-board/arcania-board.places-tone.webp";
import ground from "../../../../assets/kits/arcania-board/arcania-board.ground.webp";
import { shades, type Palette } from "./palette";

type Piece = {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  slot: Uint8Array;
  index: ArrayLike<number>;
  joints?: Uint16Array;
  weights?: Float32Array;
  rig?: string;
};
type Rig = { root: Object3D; names: string[]; inverses: Matrix4[] };
export type Movement = {
  seconds: number;
  metresPerSecond: number;
  /** When it hits. */
  at: number;
};
export type Kit = {
  pieces: Map<string, Piece>;
  rigs: Map<string, Rig>;
  /** `run.arms` for people, `hound.move` for a creature. */
  clips: Map<string, AnimationClip>;
  tone: { people: Texture; creatures: Texture; places: Texture };
  ground: Texture;
};

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const parse = async (url: string) =>
  loader.parseAsync(await (await fetch(url)).arrayBuffer(), "");
const original = (o: Object3D): string => o.userData.name ?? o.name;

async function picture(url: string) {
  const texture = await new TextureLoader().loadAsync(url);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function read(mesh: Mesh): Piece {
  const { attributes, index } = mesh.geometry;
  const count = attributes.position.count;
  const floats = (name: string, size: number) => {
    const from = attributes[name];
    const out = new Float32Array(count * size);
    for (let i = 0; i < count; i++)
      for (let c = 0; c < size; c++)
        out[i * size + c] = from.getComponent(i, c);
    return out;
  };
  const slot = new Uint8Array(count);
  for (let i = 0; i < count; i++)
    slot[i] = Math.round(attributes.color.getX(i) * 255);
  const position = floats("position", 3);
  const normal = floats("normal", 3);
  let at = mesh.matrixWorld;
  let joints: Uint16Array | undefined;
  let weights: Float32Array | undefined;
  if (mesh instanceof SkinnedMesh) {
    // Packed positions are unpacked by the skin's matrices, each piece in its
    // own way. Undo that, so that every piece shares the skeleton's own.
    const { bones, boneInverses } = (mesh as SkinnedMesh).skeleton;
    at = bones[0].matrixWorld.clone().multiply(boneInverses[0]);
    joints = Uint16Array.from(floats("skinIndex", 4));
    weights = floats("skinWeight", 4);
  }
  const p = new Vector3();
  for (let i = 0; i < count; i++) {
    p.fromArray(position, i * 3)
      .applyMatrix4(at)
      .toArray(position, i * 3);
    p.fromArray(normal, i * 3)
      .normalize()
      .toArray(normal, i * 3);
  }
  return {
    position,
    normal,
    slot,
    joints,
    weights,
    uv: floats("uv", 2),
    index: index!.array,
  };
}

async function load(): Promise<Kit> {
  const [person, beast, place, human, animal, building, top] =
    await Promise.all([
      parse(people),
      parse(creatures),
      parse(places),
      picture(peopleTone),
      picture(creaturesTone),
      picture(placesTone),
      picture(ground),
    ]);
  const kit: Kit = {
    pieces: new Map(),
    rigs: new Map(),
    clips: new Map(),
    tone: { people: human, creatures: animal, places: building },
    ground: top,
  };
  for (const { scene, animations } of [person, beast, place]) {
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      let rig: string | undefined;
      if (o instanceof SkinnedMesh) {
        const { bones } = o.skeleton;
        let top: Object3D = bones[0];
        while (!original(top).startsWith("rig.")) top = top.parent!;
        rig = original(top).slice(4);
        if (!kit.rigs.has(rig))
          kit.rigs.set(rig, {
            root: top.children.find((c) => (c as Bone).isBone)!,
            names: bones.map((b) => b.name),
            inverses: bones.map((b) => b.matrixWorld.clone().invert()),
          });
      }
      kit.pieces.set(original(o), { ...read(o), rig });
    });
    for (const clip of animations) kit.clips.set(clip.name, clip);
  }
  return kit;
}

let loading: Promise<Kit> | undefined;
/** Every board shares one kit. A failed download is tried again next time. */
export function loadKit() {
  loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/** Pieces as one geometry, each corner in the colour its slot has. Without a
 * palette of its own a piece takes the first. */
export function paint(kit: Kit, names: string[], palettes: Palette[]) {
  const parts = names.map((name) => {
    const piece = kit.pieces.get(name);
    if (!piece) throw new Error("The board kit has no " + name);
    return piece;
  });
  const count = parts.reduce((n, p) => n + p.slot.length, 0);
  const corners = parts.reduce((n, p) => n + p.index.length, 0);
  const skinned = !!parts[0].joints;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const tint = new Float32Array(count * 4);
  const joints = new Uint16Array(skinned ? count * 4 : 0);
  const weights = new Float32Array(skinned ? count * 4 : 0);
  const index = new Uint32Array(corners);
  let vertex = 0;
  let corner = 0;
  parts.forEach((p, k) => {
    const colours = shades(palettes[k] ?? palettes[0]);
    position.set(p.position, vertex * 3);
    normal.set(p.normal, vertex * 3);
    uv.set(p.uv, vertex * 2);
    if (skinned) {
      joints.set(p.joints!, vertex * 4);
      weights.set(p.weights!, vertex * 4);
    }
    p.slot.forEach((slot, i) => tint.set(colours[slot], (vertex + i) * 4));
    for (let i = 0; i < p.index.length; i++)
      index[corner + i] = p.index[i] + vertex;
    vertex += p.slot.length;
    corner += p.index.length;
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setAttribute("tint", new BufferAttribute(tint, 4));
  if (skinned) {
    geometry.setAttribute("skinIndex", new BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  }
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

/** A skeleton of its own, in the pose the pieces were modelled in. */
export function skeleton(kit: Kit, name: string) {
  const rig = kit.rigs.get(name)!;
  const root = rig.root.clone(true);
  const bones = rig.names.map((n) => root.getObjectByName(n) as Bone);
  return {
    root,
    bone: (n: string) => root.getObjectByName(n),
    skeleton: new Skeleton(bones, rig.inverses),
  };
}
