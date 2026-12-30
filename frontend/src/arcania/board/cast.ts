// Who stands on the board as what. A figure is a family of body (people in
// parts, or a creature), then what the Card changes about it: parts, colours,
// size. A new Card needs one entry here; without one it gets the look of its
// family from its own numbers (`stranger`).
import type { Card } from "../engine";
import type { Palette } from "./palette";

export type Stance =
  | "arms"
  | "spear"
  | "easy"
  | "staff"
  | "two"
  | "bow"
  | "fists"
  | "heavy"
  | "ride";
export type Element =
  | "blade"
  | "arrow"
  | "stone"
  | "fire"
  | "frost"
  | "storm"
  | "arcane"
  | "light"
  | "nature"
  | "water"
  | "blood"
  | "wind";
/** Pieces of the kit; a pair paints one of them differently. */
type Part = string | [string, Palette];
export type Look = {
  /** People: a body, a head, what they hold and wear. */
  parts?: Part[];
  /** Or a creature, and what a Card adds to it. */
  creature?: string;
  with?: string[];
  /** Whoever sits on the creature. */
  rider?: Look;
  colours: Palette;
  /** Hexes a metre of the model takes. */
  size: number;
  stance: Stance;
  /** The blow, when it is not the stance's own. */
  strike?: "throw" | "cast";
  /** What it hits with, and what flies when it is ranged. */
  element: Element;
  shot?: "arrow" | "boulder" | "bolt" | "orb";
  /** Hovers this high. */
  float?: number;
  /** Light rather than flesh. */
  ghost?: boolean;
};

const person = (
  stance: Stance,
  element: Element,
  size: number,
  parts: Part[],
  colours: Palette,
  more: Partial<Look> = {},
): Look => ({ stance, element, size, parts, colours, ...more });
const beast = (
  creature: string,
  element: Element,
  size: number,
  colours: Palette,
  more: Partial<Look> = {},
): Look => ({ stance: "easy", creature, element, size, colours, ...more });

/** In the order of the Hero list. Each follows its painted portrait. */
export const heroes: Look[] = [
  // Runekeeper
  person(
    "staff",
    "arcane",
    0.72,
    ["body.robe", "head.runekeeper", "hand.runestaff", "back.cloak"],
    {
      cloth: 0x12959c,
      hair: 0xece8dc,
      skin: 0xc78c68,
      glow: 0x74f7ff,
      wood: 0x7b5a34,
    },
    { strike: "cast", shot: "orb" },
  ),
  // Pyromancer
  person(
    "easy",
    "fire",
    0.7,
    ["body.robe", "head.pyromancer", "hand.orb", "back.cloak"],
    { cloth: 0xb0261b, hair: 0xe0501a, skin: 0xedb692, glow: 0xffa838 },
    { strike: "cast", shot: "orb" },
  ),
  // Chronomancer
  person(
    "arms",
    "light",
    0.7,
    [
      "body.robe",
      "head.chronomancer",
      "back.clock",
      "back.amulet",
      "hand.saber",
    ],
    {
      cloth: 0x2c3c9a,
      hair: 0xe2e6f0,
      skin: 0xeab998,
      glow: 0xffeeb0,
      steel: 0xf0cf74,
    },
  ),
  // Warden
  person(
    "spear",
    "nature",
    0.74,
    [
      "body.heavy",
      "head.warden",
      "back.leaves",
      "back.cloak",
      "hand.leafspear",
      "off.leaf",
    ],
    {
      cloth: 0x2f7a3a,
      plate: 0xa2a48c,
      hair: 0x5d3a20,
      moss: 0x63a03e,
      skin: 0xd09a72,
    },
  ),
  // Battlemage
  person(
    "two",
    "arcane",
    0.72,
    ["body.heavy", "head.battlemage", "hand.runeblade", "back.cloak"],
    {
      cloth: 0x6a2bb0,
      plate: 0x7c62b8,
      hair: 0x35204a,
      skin: 0xe6b094,
      glow: 0xd08bff,
    },
  ),
  // Barbarian
  person(
    "two",
    "blade",
    0.76,
    [
      "body.brute",
      "head.barbarian",
      ["back.fur", { hair: 0xb9ae9f }],
      "hand.greataxe",
    ],
    { hair: 0xb04c1e, skin: 0xcf8a62, cloth2: 0x5b4334, glow: 0x3f8be0 },
  ),
  // Archer
  person(
    "bow",
    "arrow",
    0.7,
    ["body.coat", "head.archer", "off.greatbow", "back.quiver", "back.cloak"],
    {
      cloth: 0x3f7f3a,
      cloth2: 0x6a5236,
      hair: 0x8a4520,
      skin: 0xe8b28e,
      glow: 0xf4e6a0,
    },
    { shot: "arrow" },
  ),
  // Builder
  person(
    "two",
    "stone",
    0.73,
    ["body.heavy", "head.builder", "hand.gearhammer", "back.gears"],
    {
      cloth: 0x94382a,
      plate: 0xbb843e,
      hair: 0xd3a868,
      skin: 0xd99a74,
      glow: 0xffc860,
    },
  ),
];

const straw = 0xb79a4e;
/** Every Unit of the catalogue, by family. */
export const units: Record<string, Look> = {
  // Soldiers: plate, a helm, the side's tabard and shield.
  "ember-squire": person(
    "arms",
    "fire",
    0.57,
    ["body.plate", "head.helm", "head.crest", "hand.sword", "off.round"],
    { plate: 0xc0672a, cloth: 0x7a2a1c, glow: 0xffb050 },
  ),
  "shield-adept": person(
    "arms",
    "light",
    0.6,
    ["body.plate", "head.halohelm", "hand.sword", "off.kite", "back.cape"],
    { plate: 0xe6c063, cloth: 0xe9dfc8, glow: 0xffefb0 },
  ),
  "banner-guard": person(
    "spear",
    "blade",
    0.59,
    ["body.plate", "head.sallet", "hand.banner", "off.round"],
    { plate: 0x9fb0c0, cloth: 0x4a5a72 },
  ),
  oathsmith: person(
    "arms",
    "fire",
    0.6,
    ["body.heavy", "head.beard", "hand.hammer", "back.gears"],
    { plate: 0x6e6a70, cloth: 0x6a4630, hair: 0x7c3a1e, glow: 0xff9a40 },
  ),
  // Fighters: quick, bare-armed.
  "rune-bruiser": person(
    "arms",
    "arcane",
    0.6,
    ["body.brute", "head.beard", "hand.mace"],
    { skin: 0xb87a58, hair: 0x33262a, cloth2: 0x3f4a5c, steel: 0x7fdfe6 },
  ),
  "blade-dancer": person(
    "arms",
    "blade",
    0.57,
    ["body.fighter", "head.tail", "hand.saber", "hand.saber2"],
    { cloth: 0x8a2f6e, cloth2: 0x33283f, hair: 0x2a1c22, skin: 0xc58a66 },
  ),
  "ridge-berserker": person(
    "two",
    "blade",
    0.6,
    ["body.brute", "head.hornhelm", "hand.greataxe"],
    { hair: 0xc77a34, plate: 0x7b7f86, cloth2: 0x5b3f2c },
  ),
  "field-mason": person(
    "arms",
    "stone",
    0.56,
    ["body.fighter", "head.beard", "hand.hammer"],
    { cloth: 0x9c8a66, cloth2: 0x5c5148, hair: 0x8c8478 },
  ),
  "glass-duelist": person(
    "arms",
    "frost",
    0.57,
    ["body.fighter", "head.tail", "hand.sword", "back.cape"],
    { cloth: 0xdfe9f2, cloth2: 0x4b6b86, hair: 0xe6dcc0, steel: 0x8ff2ff },
  ),
  "cinder-monk": person("fists", "fire", 0.57, ["body.fighter", "head.beard"], {
    cloth: 0xd06a22,
    cloth2: 0x7a2e18,
    hair: 0xb8aea0,
    skin: 0xc48c66,
  }),
  "vault-runner": person(
    "arms",
    "blade",
    0.55,
    ["body.fighter", "head.turban", "hand.saber", "back.pack"],
    { cloth: 0x3a3350, cloth2: 0xb58a4a, hair: 0x1e1a22 },
  ),
  // Mages and healers: robes and staves.
  "prism-initiate": person(
    "staff",
    "arcane",
    0.54,
    ["body.robe", "head.short", "hand.staff"],
    { cloth: 0xe2def0, hair: 0x7a4a8c, glow: 0xffa4f4, wood: 0xa88a6a },
    { strike: "cast" },
  ),
  "flame-weaver": person(
    "easy",
    "fire",
    0.59,
    ["body.robe", "head.long", "hand.orb"],
    { cloth: 0xc24a18, hair: 0x2c1c1c, glow: 0xffa030 },
    { strike: "cast" },
  ),
  "phoenix-adept": person(
    "staff",
    "fire",
    0.62,
    ["body.robe", "head.tail", "hand.flamestaff", "back.wings"],
    { cloth: 0xe8a52a, cloth2: 0xe0561c, hair: 0xc8431a, glow: 0xffc850 },
    { strike: "cast" },
  ),
  "briar-nurse": person(
    "staff",
    "nature",
    0.55,
    ["body.robe", "head.veil", "hand.crook"],
    { cloth: 0x7fa06c, cloth2: 0xf0e9d8, glow: 0xff9cc0 },
  ),
  "tangle-witch": person(
    "staff",
    "nature",
    0.58,
    ["body.robe", "head.pointed", "hand.crook"],
    { cloth: 0x46603a, hair: 0x9a4a2a, glow: 0xb4ff70, skin: 0xc9b48a },
    { strike: "cast", shot: "orb" },
  ),
  "lantern-clerk": person(
    "staff",
    "light",
    0.55,
    ["body.robe", "head.hat", "hand.lantern", "off.book"],
    { cloth: 0x3a588c, cloth2: 0x2c3a5a, hair: 0xb58a50, glow: 0xffd680 },
  ),
  "relic-bearer": person(
    "easy",
    "light",
    0.56,
    ["body.robe", "head.hood", "back.chest"],
    { cloth: 0x8a6a44, wood: 0x6c4424, glow: 0xffe28a },
  ),
  // Hunters and people of the road: long coats.
  "rune-runner": person(
    "easy",
    "arcane",
    0.54,
    ["body.coat", "head.hood", "back.pack"],
    { cloth: 0x3f7f96, cloth2: 0x2f4552, hair: 0x4a3322 },
  ),
  pathfinder: person(
    "spear",
    "blade",
    0.55,
    ["body.coat", "head.hat", "hand.spear"],
    { cloth: 0x7a6a3c, cloth2: 0x4a4030, hair: 0x6a4426 },
  ),
  "road-scholar": person(
    "easy",
    "arcane",
    0.55,
    ["body.coat", "head.hat", "off.book", "back.pack"],
    { cloth: 0x74508a, cloth2: 0x40304c, hair: 0xa8a090 },
  ),
  "orchard-keeper": person(
    "arms",
    "nature",
    0.58,
    ["body.coat", "head.hat", "hand.axe", "back.leaves"],
    { cloth: 0x8a5a34, cloth2: straw, hair: 0x7c4a26 },
  ),
  "reed-sniper": person(
    "bow",
    "arrow",
    0.54,
    ["body.coat", "head.hat", "off.bow", "back.quiver"],
    { cloth: 0x8f9150, cloth2: straw, hair: 0x5a4028 },
    { shot: "arrow" },
  ),
  "mossbow-scout": person(
    "bow",
    "arrow",
    0.55,
    ["body.coat", "head.hood", "off.bow", "back.quiver"],
    { cloth: 0x557a3a, cloth2: 0x4a4230, hair: 0x6a3a20 },
    { shot: "arrow" },
  ),
  "canopy-hunter": person(
    "bow",
    "arrow",
    0.56,
    ["body.coat", "head.tail", "off.bow", "back.leaves"],
    { cloth: 0x2f6a4a, cloth2: 0x5a4630, hair: 0x3a2418, skin: 0xa8704c },
    { shot: "arrow" },
  ),
  "moonlit-stalker": person(
    "bow",
    "arrow",
    0.59,
    ["body.coat", "head.cowl", "off.greatbow", "back.cloak"],
    { cloth: 0x3a4080, cloth2: 0x23264a, glow: 0xd6e2ff, wood: 0x8a8fb0 },
    { shot: "arrow" },
  ),
  "dune-marksman": person(
    "bow",
    "arrow",
    0.59,
    ["body.coat", "head.turban", "off.greatbow", "back.quiver"],
    { cloth: 0xcba062, cloth2: 0xeadfc4, skin: 0x9c6a48, glow: 0xffd070 },
    { shot: "arrow" },
  ),
  "quarry-slinger": person(
    "arms",
    "stone",
    0.55,
    ["body.fighter", "head.sallet", "hand.sling"],
    { cloth: 0x7c6a58, cloth2: 0x4c4440, plate: 0x9aa4ae },
    { strike: "throw", shot: "boulder" },
  ),
  // Golems and constructs: heavy, slow, bigger than a man.
  stoneguard: person(
    "heavy",
    "stone",
    0.56,
    ["body.golem", "head.golem", "off.tower"],
    { stone: 0xc2b9a4, glow: 0x6fe6ff, moss: 0x7a9a48 },
  ),
  "vanguard-golem": person(
    "heavy",
    "stone",
    0.66,
    ["body.golem", "head.golem", "back.standard"],
    { stone: 0xb08f72, glow: 0xffc860, moss: 0x8a9a4c },
  ),
  "iron-colossus": person("heavy", "fire", 0.74, ["body.iron", "head.iron"], {
    plate: 0x73808e,
    steel: 0x4e5866,
    glow: 0xff8a3a,
  }),
  "armory-colossus": person(
    "heavy",
    "blade",
    0.74,
    ["body.iron", "head.iron", "hand.greatsword", "off.tower"],
    { plate: 0xb07f42, steel: 0xd2dce4, glow: 0xffd070 },
  ),
  "cairn-walker": person(
    "heavy",
    "stone",
    0.78,
    ["body.golem", "head.golem", "back.spikes"],
    { stone: 0x93a6b4, moss: 0x4e8a66, glow: 0x9ff0d0 },
  ),
  "grove-cathedral": person(
    "heavy",
    "nature",
    0.8,
    ["body.golem", "head.golem", "back.grove"],
    { stone: 0x7a7360, moss: 0x5f9a42, glow: 0xd8ff8a },
  ),
  "the-walking-caldera": person(
    "heavy",
    "fire",
    0.9,
    ["body.golem", "head.golem", "back.caldera"],
    { stone: 0x7c5650, dark: 0x3a2422, moss: 0xa8401e, glow: 0xff8a2a },
  ),
  "last-sanctuary": person(
    "heavy",
    "light",
    0.88,
    ["body.golem", "head.golem", "back.chapel", "off.tower"],
    { stone: 0xcfc7b0, cloth2: 0x3f6a8a, moss: 0x8a9a5a, glow: 0xffe8a0 },
  ),
  // Spirits and fiends.
  "coal-imp": person("fists", "fire", 0.5, ["body.imp", "head.imp"], {
    skin: 0x4a3536,
    dark: 0x201618,
    glow: 0xff7a2a,
  }),
  "dew-sprite": person(
    "staff",
    "water",
    0.44,
    ["body.robe", "head.long", "back.vanes", "hand.crook"],
    {
      cloth: 0x7fd8c8,
      hair: 0x4fb0b8,
      skin: 0xc8f0e4,
      glow: 0xb8fff0,
      trim: 0xe8f8f0,
    },
    { float: 0.14 },
  ),
  glasswing: person(
    "bow",
    "light",
    0.5,
    ["body.fighter", "head.tail", "back.vanes", "off.bow"],
    { cloth: 0xc8e8f0, cloth2: 0x7a9ac0, hair: 0xf0d890, glow: 0xa8f4ff },
    { float: 0.12, shot: "arrow" },
  ),
  skybreaker: person(
    "bow",
    "storm",
    0.84,
    ["body.heavy", "head.halohelm", "back.wings", "off.greatbow"],
    { plate: 0xd6deea, cloth: 0x3f74c8, cloth2: 0xf0f2f6, glow: 0xfff2a8 },
    { float: 0.08, shot: "arrow" },
  ),
  // Beasts.
  "swift-familiar": beast(
    "hound",
    "arcane",
    0.62,
    { skin: 0x3f8fe6, hair: 0x8fe4ff, dark: 0x8fe4ff, glow: 0xc4f8ff },
    { with: ["hound+flames"], ghost: true },
  ),
  "ash-hound": beast("hound", "fire", 0.64, {
    skin: 0x6a6068,
    hair: 0x3a3238,
    glow: 0xff8038,
  }),
  "kiln-hound": beast(
    "hound",
    "fire",
    0.66,
    { skin: 0xa0452a, hair: 0x4a2420, glow: 0xffa838 },
    { with: ["hound+flames"] },
  ),
  "rime-lynx": beast(
    "lynx",
    "frost",
    0.68,
    { skin: 0xb8cfe2, cloth2: 0xf0f6fa, glow: 0xa4ecff },
    { with: ["lynx+frost"] },
  ),
  frostjaw: beast("bear", "frost", 0.62, {
    skin: 0xc6d8e6,
    cloth2: 0x8fa9c0,
    glow: 0x9ce8ff,
  }),
  "spring-elk": beast("elk", "nature", 0.6, {
    skin: 0xb07c4e,
    hair: 0x6a4a30,
    cloth2: 0xeadfc8,
    moss: 0x6fa84a,
    glow: 0xffb4d8,
  }),
  "scroll-mouse": beast("mouse", "arcane", 0.84, {
    skin: 0xb89c84,
    cloth2: 0xf0c8b8,
    glow: 0xff9cb0,
  }),
  burrling: beast("burr", "nature", 0.86, {
    moss: 0x6f8f3e,
    hair: 0xc8a860,
    wood: 0x7a5434,
    glow: 0xffe070,
  }),
  "bronze-tortoise": beast("tortoise", "stone", 0.84, {
    plate: 0xc08a48,
    skin: 0x7f8a54,
    cloth2: 0xb8b080,
    glow: 0xffd880,
  }),
  "shell-beetle": beast("beetle", "blade", 0.68, {
    plate: 0x3f9a86,
    glow: 0xffe27a,
  }),
  "siege-beetle": beast(
    "beetle",
    "stone",
    0.92,
    { plate: 0x5b4a86, steel: 0xb8b0a0, glow: 0xffa050 },
    { with: ["beetle+ram"] },
  ),
  "lava-drake": beast("drake", "fire", 0.68, {
    skin: 0x8a3226,
    cloth2: 0xd8a070,
    hair: 0xd86a30,
    glow: 0xffb040,
  }),
  "pennant-rider": beast(
    "horse",
    "blade",
    0.5,
    { skin: 0xd8c4a4, hair: 0x6a4c34 },
    {
      rider: person(
        "ride",
        "blade",
        0.5,
        ["body.plate", "head.sallet", "hand.banner"],
        { plate: 0xb0bcc8, cloth: 0x4a5a78 },
      ),
    },
  ),
  // In the air and in the water.
  "archive-owl": beast(
    "owl",
    "arcane",
    0.78,
    { skin: 0x9a7450, hair: 0x5e432e, cloth2: 0xecdcbc, glow: 0xffce58 },
    { shot: "orb" },
  ),
  "tempest-roc": beast("roc", "storm", 0.74, {
    skin: 0x3f6296,
    hair: 0x263a62,
    cloth2: 0xe4ecf4,
    glow: 0xb0ecff,
  }),
  "glass-wyvern": beast("wyvern", "fire", 0.74, {
    skin: 0x4fb4d8,
    cloth2: 0xbfeef4,
    hair: 0x7fd8f0,
    glow: 0xff9ad8,
  }),
  "star-whale": beast(
    "whale",
    "arcane",
    0.8,
    { skin: 0x34499e, cloth2: 0xc8d6f0, glow: 0xfff0a0 },
    { float: 0.06 },
  ),
  "tide-leviathan": beast("leviathan", "water", 0.8, {
    skin: 0x1f8a90,
    cloth2: 0xbfe8d8,
    hair: 0x3fb8b8,
    glow: 0xa8fff4,
  }),
  // Engines.
  "cliff-ballista": beast(
    "ballista",
    "arrow",
    0.76,
    { glow: 0xffd070 },
    {
      shot: "bolt",
    },
  ),
  "dawn-trebuchet": beast(
    "trebuchet",
    "stone",
    0.7,
    { wood: 0xa0713e, glow: 0xffd860 },
    { shot: "boulder" },
  ),
  "horizon-cannon": beast(
    "cannon",
    "fire",
    0.86,
    { plate: 0xc89446, glow: 0xffb850 },
    { shot: "boulder" },
  ),
};

const dyes = [
  0x8a4a34, 0x3f6f8a, 0x6a5a94, 0x4f7a4a, 0xa87a3a, 0x7a3f5e, 0x4a5a6c,
  0x94683c,
];
function hash(text: string) {
  let n = 7;
  for (const c of text) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  return n;
}
/** A look for a Unit nobody has described: its family follows its numbers. */
export function stranger(card: Card): Look {
  const kind = card.kind.type === "unit" ? card.kind : undefined;
  const dye = dyes[hash(card.id) % dyes.length];
  const colours: Palette = { cloth: dye, plate: dyes[hash(card.name) % 8] };
  const size = 0.52 + 0.035 * Math.min(6, card.cost);
  if (!kind || kind.armor >= 5)
    return person("heavy", "stone", size, ["body.golem", "head.golem"], {
      stone: dye,
    });
  if (kind.ranged)
    return person(
      "bow",
      "arrow",
      size,
      ["body.coat", "head.hood", "off.bow", "back.quiver"],
      colours,
      { shot: "arrow" },
    );
  if (kind.maxAp >= 4)
    return person(
      "easy",
      "blade",
      size,
      ["body.coat", "head.hood", "back.pack"],
      colours,
    );
  if (kind.arrival)
    return person(
      "staff",
      "arcane",
      size,
      ["body.robe", "head.short", "hand.staff"],
      colours,
      { strike: "cast" },
    );
  if (kind.attack >= 3)
    return person(
      "two",
      "blade",
      size,
      ["body.brute", "head.hornhelm", "hand.greataxe"],
      colours,
    );
  return person(
    "arms",
    "blade",
    size,
    ["body.plate", "head.sallet", "hand.sword", "off.round"],
    colours,
  );
}
export const lookOf = (card: Card) => units[card.id] ?? stranger(card);

export type Site = { pieces: string[]; colours: Palette };
const site = (pieces: string[], colours: Palette = {}): Site => ({
  pieces,
  colours: { team: 0xb8923e, ...colours },
});
export const buildings: Record<string, Site> = {
  "mana-well": site(["well"], { glow: 0x2fc4dc }),
  "deep-well": site(["well", "well.deep"], { glow: 0x3f86e8 }),
  "stone-bastion": site(["bastion"], { cloth: 0x2f5f70 }),
  "hill-fort": site(["palisade"], { cloth: 0x8a6a3a }),
  "iron-garden": site(["garden"], {
    plate: 0x5a6472,
    team: 0x9a3a5c,
    glow: 0xffc0d0,
  }),
  watchtower: site(["watchtower"], { cloth: 0x7a3a2c, glow: 0xffd070 }),
  "arrow-slit": site(["arrowslit"], { glow: 0xffb050 }),
  "storm-spire": site(["spire"], { stone: 0x565f7c, glow: 0xa8d8ff }),
  "war-foundry": site(["foundry"], { stone: 0x8a5a4a, glow: 0xff8c34 }),
  "dragon-kiln": site(["kiln"], { stone: 0x6a4a48, glow: 0xff7a24 }),
  "healing-font": site(["font"], { cloth: 0xd8e4d8, glow: 0x8cffc0 }),
  "field-tent": site(["tent"], { cloth: 0xd8c8a0, glow: 0x9cffb0 }),
  sanctum: site(["chapel"], { cloth: 0x4a5f9a, glow: 0xa0c8ff }),
  "sun-chapel": site(["chapel", "sun"], { cloth: 0xc8923a, glow: 0xffe08a }),
  "drill-yard": site(["yard"], { hair: 0xc8a860 }),
  "war-college": site(["college"], { cloth: 0x5a3a7a, glow: 0xd8b0ff }),
  "signal-fire": site(["beacon"], { glow: 0xffa040 }),
};
/** What a Building nobody has described looks like: what it does. */
export function siteOf(card: Card): Site {
  const known = buildings[card.id];
  if (known || card.kind.type !== "building") return known ?? site(["bastion"]);
  switch (card.kind.effect.type) {
    case "turnStartMana":
      return buildings["mana-well"];
    case "activatedDamageLine":
      return buildings.watchtower;
    case "activatedHeal":
      return buildings["healing-font"];
    case "auraStatBonus":
      return buildings["stone-bastion"];
  }
}

const words: [Element, RegExp][] = [
  [
    "fire",
    /ember|cinder|meteor|fire|pyre|comet|solar|volcan|coal|flare|flask|phoenix/,
  ],
  ["frost", /frost|freeze|white|winter|ice|shatter|rime|perma|cool|diamond/],
  ["storm", /spark|thunder|storm|static|overload|rail|needle/],
  ["blood", /leech|blood|night|soul|hollow|quietus|vulture|final/],
  ["water", /tide|abyss|rain|undertow|font|canteen/],
  ["wind", /gust|wind|ramjet|clap|fleet|vault/],
  ["nature", /briar|snare|thorn|maze|spring|garden|mend|salve|grapnel|hook/],
  ["stone", /fault|siege|hammer|anvil|bastion|fortify|totem|anchor|iron/],
  [
    "arrow",
    /arrow|scope|quiver|lonely|trail|pincer|ambush|pack|toll|sabotage|salt|slit|lens/,
  ],
  ["light", /sun|dawn|star|prism|hearth|chapel|sanct|eclipse|royal|castle/],
];
/** What a Spell or an ability is made of: its name says it. */
export const elementOf = (id: string): Element =>
  words.find(([, words]) => words.test(id))?.[0] ?? "arcane";
